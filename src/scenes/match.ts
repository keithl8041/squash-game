import { Camera } from '../engine/camera';
import { roundRect, text } from '../engine/draw';
import { mulberry32, type Rng } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import type { BallEvent } from '../game/ball';
import { CpuControl, HumanControl, IdleControl, stepWith, type Controller } from '../game/controllers';
import { distToT } from '../game/court';
import { DRILLS, DrillRunner } from '../game/drills';
import { LADDER, rungSkill } from '../game/ladder';
import { MatchSim } from '../game/sim';
import { drawBackGlass, drawBackdrop, drawCourt } from '../render/courtRenderer';
import { Effects } from '../render/effects';
import { drawBall, drawLandingMarker, drawPlayer, drawShadows, drawTArrow, drawTrail } from '../render/entityRenderer';
import { DrillMode } from './drillMode';
import { MatchAudio } from './matchAudio';
import type { MatchMode, ModeHost } from './matchMode';
import { PLAYER_COLORS, type App, type Scene } from './scene';
import { SetupScene } from './setup';
import { VersusMode } from './versusMode';

const TRAIL_LEN = 10;
/** Show the landing marker only for balls above playable height. */
const LANDING_HINT_MIN_Y = 1.8;

interface Setup {
  sim: MatchSim;
  controllers: [Controller, Controller];
  drill: DrillRunner | null;
}

/** Builds the sim and decides who controls each player, from the setup screen's choices. */
function setUp(app: App, rng: Rng): Setup {
  const s = app.settings;
  const rung = s.mode === 'ladder' ? LADDER[s.rung] : null;
  const ballType = BALL_TYPES[rung ? rung.ballIndex : s.ballIndex];
  const skill = rung ? rungSkill(rung) : ballType.cpu;
  const names: [string, string] = ['PLAYER 1', s.mode === 'drills' ? 'FEEDER' : s.mode === '2p' ? 'PLAYER 2' : rung ? rung.short : 'CPU'];
  const sim = new MatchSim(ballType, names, PLAYER_COLORS, [1, s.mode === '2p' || s.mode === 'drills' ? 1 : skill.aimError], rng);

  if (s.mode === 'drills') {
    const drill = new DrillRunner(DRILLS[s.drill], sim, Date.now() & 0xffff);
    return { sim, controllers: [new HumanControl(app.input, 0, false, 'P1'), new IdleControl()], drill };
  }
  if (s.mode === '2p') {
    return { sim, controllers: [new HumanControl(app.input, 0, true, 'P1'), new HumanControl(app.input, 1, true, 'P2')], drill: null };
  }
  // `?demo`: the CPU plays player 1 too (for watching on a phone).
  const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');
  const p1 = demo ? new CpuControl(sim, 0, BALL_TYPES[3].cpu, rng, undefined, 'P1') : new HumanControl(app.input, 0, false, 'P1');
  return { sim, controllers: [p1, new CpuControl(sim, 1, skill, rng, rung?.style)], drill: null };
}

/** Steps the sim, draws the court and handles pause; the mode owns the rules around it. */
export class MatchScene implements Scene, ModeHost {
  readonly sim: MatchSim;
  readonly controllers: [Controller, Controller];
  readonly effects = new Effects();
  readonly audio: MatchAudio;
  private mode: MatchMode;
  private cam = new Camera();
  private paused = false;
  private frozen = 0;
  private time = 0;
  private trail: { x: number; y: number; z: number }[] = [];
  private landing: { x: number; z: number } | null = null;

  constructor(readonly app: App) {
    const { sim, controllers, drill } = setUp(app, mulberry32(Date.now() & 0xffffffff));
    this.sim = sim;
    this.controllers = controllers;
    this.audio = new MatchAudio(app.sound, sim.ballType);
    this.mode = drill ? new DrillMode(this, drill) : new VersusMode(this);
    this.cam.fit(VIEW_W, VIEW_H, { top: 78, bottom: 14, side: 40 });
  }

  hitstop(seconds: number): void {
    this.frozen = seconds;
  }

  update(dt: number): void {
    const inp = this.app.input;
    this.time += dt;
    if (inp.wasPressed('Escape', 'KeyP', 'PadStart')) {
      this.paused = !this.paused;
      this.app.sound.play(this.paused ? 'ui_back' : 'ui_select');
    }
    if (this.paused) {
      if (inp.wasPressed('KeyQ', 'PadBack')) this.app.go(new SetupScene(this.app));
      return;
    }
    this.effects.update(dt);
    this.mode.update(dt);
    if (this.frozen > 0) {
      this.frozen -= dt;
      return;
    }

    const sim = this.sim;
    for (const ev of stepWith(sim, this.controllers, dt)) {
      if (ev.type === 'ball') this.effects.mark(ev.e);
      else if (ev.type === 'strike' || ev.type === 'serveReady') this.trail = [];
      this.mode.onEvent(ev);
    }
    this.audio.afterStep(dt, sim.players);
    this.mode.afterStep(dt);

    const b = sim.ball;
    if (!b.held) {
      this.trail.push({ x: b.x, y: b.y, z: b.z });
      if (this.trail.length > TRAIL_LEN) this.trail.shift();
    }
    this.landing = this.predictLanding();
  }

  /** Where the ball will first hit the floor, once it's off the front wall (per the level's hint). */
  private predictLanding(): { x: number; z: number } | null {
    const { ball, referee, ballType } = this.sim;
    if (ballType.landingHint <= 0 || this.sim.state !== 'rally') return null;
    // Easy balls mark every shot's landing; harder ones only high balls, then none.
    const minY = ballType.landingHint >= 0.75 ? 0 : LANDING_HINT_MIN_Y;
    if (referee.phase !== 'live' || referee.floorBounces > 0 || ball.y < minY) return null;
    const b = ball.copy();
    const events: BallEvent[] = [];
    for (let i = 0; i < 480; i++) {
      events.length = 0;
      b.step(1 / 120, events);
      const floor = events.find((e) => e.surface === 'floor');
      if (floor) return { x: floor.x, z: floor.z };
    }
    return null;
  }

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    const { ball, ballType } = this.sim;
    const mode = this.mode;
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    ctx.save();
    const sh = this.effects.shakeOffset(Math.random);
    ctx.translate(sh.x, sh.y);

    const shown = mode.shown;
    const tPlayer = mode.tPlayer();
    drawCourt(ctx, this.cam, { tColor: tPlayer ? tPlayer.color : null, time: this.time });
    mode.drawFloor(ctx, this.cam, this.time);
    this.effects.drawMarks(ctx, this.cam);
    for (const p of shown) if (p.recovering || p === tPlayer) drawTArrow(ctx, this.cam, p, alpha, this.time);
    if (this.landing) drawLandingMarker(ctx, this.cam, this.landing, ballType.landingHint, this.time);
    const ballShown = !(mode.hideHeldBall && ball.held);
    drawShadows(ctx, this.cam, shown, ballShown ? ball : null, alpha);
    drawTrail(ctx, this.cam, this.trail);

    // Depth sort: further from the camera (smaller z) first.
    const items: { z: number; draw: () => void }[] = [
      ...(ballShown ? [{ z: ball.z, draw: () => drawBall(ctx, this.cam, ball, ballType, alpha, false) }] : []),
      ...shown.map((p) => ({
        z: p.z,
        draw: () => {
          const c = this.controllers[p.id];
          const showTCue = c.kind === 'human' && p.recovering && distToT(p.x, p.z) > 1.4;
          drawPlayer(ctx, this.cam, { p, label: c.label, showTCue }, alpha, this.time, p.z > ball.z);
        },
      })),
    ];
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    if (ballShown) drawBall(ctx, this.cam, ball, ballType, alpha, true);
    drawBackGlass(ctx, this.cam);
    this.effects.drawTexts(ctx, this.cam);
    ctx.restore();

    mode.drawHud(ctx, this.time);
    if (this.paused) this.drawPause(ctx);
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(6,8,16,0.7)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    roundRect(ctx, VIEW_W / 2 - 220, VIEW_H / 2 - 90, 440, 180, 16, 'rgba(18,24,42,0.95)', '#5be49b');
    text(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 35, { size: 42, weight: '900' });
    text(ctx, `ESC / Start resume  ·  Q / Back quit  ·  M sound ${this.app.sound.muted ? 'off' : 'on'}`, VIEW_W / 2, VIEW_H / 2 + 30, { size: 18, color: '#b8c0d6', weight: '600' });
  }
}
