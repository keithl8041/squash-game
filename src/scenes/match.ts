import { Camera } from '../engine/camera';
import { roundRect, text } from '../engine/draw';
import { mulberry32, type SeededRng } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import type { BallEvent } from '../game/ball';
import { CpuControl, HumanControl, IdleControl, stepWith, type Controller } from '../game/controllers';
import { distToT } from '../game/court';
import { DRILLS, DrillRunner } from '../game/drills';
import { TutorialRunner } from '../game/tutorial';
import { LADDER, rungSkill } from '../game/ladder';
import { Match } from '../game/match';
import { ReplayPlayer, type Clip } from '../game/replay';
import type { Ball } from '../game/ball';
import type { Player } from '../game/player';
import { MatchSim } from '../game/sim';
import { drawBackGlass, drawBackdrop, drawCourt } from '../render/courtRenderer';
import { Effects } from '../render/effects';
import { drawBall, drawLandingMarker, drawPlayer, drawShadows, drawTArrow, drawTrail } from '../render/entityRenderer';
import { DrillMode } from './drillMode';
import { MatchAudio } from './matchAudio';
import type { MatchMode, ModeHost } from './matchMode';
import { BACK_KEYS, CONFIRM_KEYS, PLAYER_COLORS, type App, type Scene } from './scene';
import { SetupScene } from './setup';
import { TutorialMode } from './tutorialMode';
import { REPLAY_KEYS, VersusMode } from './versusMode';

const TRAIL_LEN = 10;
/** Show the landing marker only for balls above playable height. */
const LANDING_HINT_MIN_Y = 1.8;

interface Setup {
  sim: MatchSim;
  controllers: [Controller, Controller];
  drill?: DrillRunner;
  tutorial?: TutorialRunner;
}

/** Builds the sim and decides who controls each player, from the setup screen's choices. */
function setUp(app: App, rng: SeededRng): Setup {
  const s = app.settings;
  const rung = s.mode === 'ladder' ? LADDER[s.rung] : null;
  const ballType = BALL_TYPES[rung ? rung.ballIndex : s.ballIndex];
  const skill = rung ? rungSkill(rung) : ballType.cpu;
  const solo = s.mode === 'drills' || s.mode === 'tutorial';
  const names: [string, string] = ['PLAYER 1', solo ? 'FEEDER' : s.mode === '2p' ? 'PLAYER 2' : rung ? rung.short : 'CPU'];
  const o = app.options;
  const match = new Match(o.gamesToWin, o.scoring);
  const sim = new MatchSim(ballType, names, PLAYER_COLORS, [1, s.mode === '2p' || solo ? 1 : skill.aimError], rng, match);
  const humansOff = (controllers: [Controller, Controller]) => {
    // Assist off: no help for the human players (a CPU keeps its tuning).
    if (o.assist === 'off') controllers.forEach((c, i) => c.kind === 'human' && (sim.players[i].assist = 0));
    return controllers;
  };

  if (s.mode === 'tutorial') {
    const human = new HumanControl(app.input, 0, false, 'P1');
    const tutorial = new TutorialRunner(sim, () => human.bindings());
    return { sim, controllers: humansOff([human, new IdleControl()]), tutorial };
  }
  if (s.mode === 'drills') {
    const drill = new DrillRunner(DRILLS[s.drill], sim, Date.now() & 0xffff);
    return { sim, controllers: humansOff([new HumanControl(app.input, 0, false, 'P1'), new IdleControl()]), drill };
  }
  if (s.mode === '2p') {
    return { sim, controllers: humansOff([new HumanControl(app.input, 0, true, 'P1'), new HumanControl(app.input, 1, true, 'P2')]) };
  }
  // `?demo`: the CPU plays player 1 too (for watching on a phone).
  const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');
  const p1 = demo ? new CpuControl(sim, 0, BALL_TYPES[3].cpu, rng, undefined, 'P1') : new HumanControl(app.input, 0, false, 'P1');
  return { sim, controllers: humansOff([p1, new CpuControl(sim, 1, skill, rng, rung?.style)]) };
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
  private replaying: { player: ReplayPlayer; onDone?: () => void } | null = null;

  constructor(readonly app: App) {
    const { sim, controllers, drill, tutorial } = setUp(app, mulberry32(app.seed ?? Date.now() & 0xffffffff));
    this.sim = sim;
    this.controllers = controllers;
    this.audio = new MatchAudio(app.sound, sim.ballType);
    this.mode = drill ? new DrillMode(this, drill) : tutorial ? new TutorialMode(this, tutorial) : new VersusMode(this);
    this.cam.fit(VIEW_W, VIEW_H, { top: 78, bottom: 14, side: 40 });
  }

  hitstop(seconds: number): void {
    this.frozen = seconds;
  }

  replay(clip: Clip, speed: number, title: string, onDone?: () => void): void {
    this.replaying = { player: new ReplayPlayer(clip, speed, title), onDone };
  }

  /** Replay in progress: play it (with its sounds) until it ends or a key skips it. */
  private updateReplay(dt: number): void {
    const r = this.replaying!;
    const inp = this.app.input;
    const events = r.player.update(dt);
    const f = r.player.frame();
    for (const ev of events) if (ev.type !== 'rallyEnd') this.audio.onEvent(ev, f.players);
    if (r.player.done || inp.wasPressed(...CONFIRM_KEYS, ...BACK_KEYS, ...REPLAY_KEYS)) {
      this.replaying = null;
      r.onDone?.();
    }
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
    if (this.replaying) {
      this.updateReplay(dt);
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

  /** Landing ring strength: the ball level's, unless the settings say always or off. */
  private landingHint(): number {
    const o = this.app.options.landing;
    return o === 'always' ? 1 : o === 'off' ? 0 : this.sim.ballType.landingHint;
  }

  /** Where the ball will first hit the floor, once it's off the front wall (per the landing hint). */
  private predictLanding(): { x: number; z: number } | null {
    const { ball, referee } = this.sim;
    const hint = this.landingHint();
    if (hint <= 0 || this.sim.state !== 'rally') return null;
    // Easy balls mark every shot's landing; harder ones only high balls, then none.
    const minY = hint >= 0.75 ? 0 : LANDING_HINT_MIN_Y;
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
    if (this.replaying) {
      this.renderReplay(ctx);
      return;
    }
    const { ball } = this.sim;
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
    if (this.landing) drawLandingMarker(ctx, this.cam, this.landing, this.landingHint(), this.time);
    const ballShown = !(mode.hideHeldBall && ball.held);
    drawShadows(ctx, this.cam, shown, ballShown ? ball : null, alpha);
    drawTrail(ctx, this.cam, this.trail);
    this.drawBodies(ctx, ballShown ? ball : null, shown, alpha, true);
    drawBackGlass(ctx, this.cam);
    this.effects.drawTexts(ctx, this.cam);
    ctx.restore();

    mode.drawHud(ctx, this.time);
    if (this.paused) this.drawPause(ctx);
  }

  /** Players and ball, depth sorted (further from the camera first). */
  private drawBodies(ctx: CanvasRenderingContext2D, ball: Ball | null, players: readonly Player[], alpha: number, cues: boolean): void {
    const { ballType } = this.sim;
    const ballZ = ball ? ball.z : -Infinity;
    const items: { z: number; draw: () => void }[] = [
      ...(ball ? [{ z: ball.z, draw: () => drawBall(ctx, this.cam, ball, ballType, alpha, false) }] : []),
      ...players.map((p) => ({
        z: p.z,
        draw: () => {
          const c = this.controllers[p.id];
          const showTCue = cues && c.kind === 'human' && p.recovering && distToT(p.x, p.z) > 1.4;
          drawPlayer(ctx, this.cam, { p, label: c.label, showTCue }, alpha, this.time, p.z > ballZ);
        },
      })),
    ];
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    if (ball) drawBall(ctx, this.cam, ball, ballType, alpha, true);
  }

  /** A replay: the recorded frame, a caption and the skip hint. */
  private renderReplay(ctx: CanvasRenderingContext2D): void {
    const r = this.replaying!.player;
    const f = r.frame();
    const alpha = r.alpha();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    drawCourt(ctx, this.cam, { tColor: null, time: this.time });
    drawShadows(ctx, this.cam, f.players, f.ball, alpha);
    this.drawBodies(ctx, f.ball, f.players, alpha, false);
    drawBackGlass(ctx, this.cam);
    ctx.fillStyle = 'rgba(6,8,16,0.55)';
    ctx.fillRect(0, 0, VIEW_W, 58);
    const blink = 0.55 + 0.45 * Math.sin(this.time * 4);
    text(ctx, `● ${r.title}`, 28, 30, { size: 20, align: 'left', color: '#ff5d5d', weight: '800', alpha: blink });
    if (r.speed < 1) text(ctx, 'SLOW MOTION', VIEW_W / 2, 30, { size: 16, color: '#dfe4f2', weight: '700' });
    text(ctx, 'ENTER / R skip', VIEW_W - 28, 30, { size: 14, align: 'right', color: '#b8c0d6', weight: '600' });
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(6,8,16,0.7)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    roundRect(ctx, VIEW_W / 2 - 220, VIEW_H / 2 - 90, 440, 180, 16, 'rgba(18,24,42,0.95)', '#5be49b');
    text(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 35, { size: 42, weight: '900' });
    text(ctx, `ESC / Start resume  ·  Q / Back quit  ·  M sound ${this.app.sound.muted ? 'off' : 'on'}`, VIEW_W / 2, VIEW_H / 2 + 30, { size: 18, color: '#b8c0d6', weight: '600' });
  }
}
