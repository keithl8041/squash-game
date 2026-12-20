import { Camera } from '../engine/camera';
import { roundRect, text } from '../engine/draw';
import { mulberry32 } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import type { BallEvent } from '../game/ball';
import { NO_INTENT, bindingsFor, keyLabel, keysLabel, readIntent, type PlayerIntent } from '../game/controls';
import { DRILLS, DrillRunner } from '../game/drills';
import { distToT } from '../game/court';
import { CpuController } from '../game/cpu';
import { LADDER, rungSkill } from '../game/ladder';
import type { RallyResult } from '../game/referee';
import { SHOT_LABEL } from '../game/shots';
import { MatchSim, type SimEvent } from '../game/sim';
import { MatchStats } from '../game/stats';
import { drawBackGlass, drawBackdrop, drawCourt } from '../render/courtRenderer';
import { Effects } from '../render/effects';
import { drawBall, drawLandingMarker, drawPlayer, drawShadows, drawTArrow, drawTrail } from '../render/entityRenderer';
import { drawBanner, drawDrillHud, drawDrillTargets, drawHud, type Banner } from '../render/hud';
import { DrillOverScene } from './drillOver';
import { GameOverScene } from './gameOver';
import { PLAYER_COLORS, type App, type Scene } from './scene';
import { MatchAudio } from './matchAudio';
import { SetupScene } from './setup';

const HITSTOP = 0.045;
const HITSTOP_MIN_SPEED = 13;
const TRAIL_LEN = 10;
/** Show the landing marker only for balls above playable height. */
const LANDING_HINT_MIN_Y = 1.8;

const CALL_TEXT: Record<RallyResult['call'], string> = {
  TIN: 'TIN!',
  DOWN: 'DOWN',
  OUT: 'OUT!',
  'NOT UP': 'NOT UP',
  FAULT: 'FAULT',
  LET: 'LET',
  STROKE: 'STROKE',
  'NO LET': 'NO LET',
};

export class MatchScene implements Scene {
  private cam = new Camera();
  private sim: MatchSim;
  private cpu: CpuController | null = null;
  /** `?demo` in the URL: the CPU plays player 1 too (for watching on a phone). */
  private demoCpu: CpuController | null = null;
  private effects = new Effects();
  private paused = false;
  private hitstop = 0;
  private time = 0;
  private banner: Banner | null = null;
  private trail: { x: number; y: number; z: number }[] = [];
  private landing: { x: number; z: number } | null = null;
  private audio: MatchAudio;
  private stats = new MatchStats();
  private drill: DrillRunner | null = null;
  /** Time since the drill finished, before the results screen. */
  private drillEnd = 0;

  constructor(private app: App) {
    const s = app.settings;
    const rng = mulberry32(Date.now() & 0xffffffff);
    const rung = s.mode === 'ladder' ? LADDER[s.rung] : null;
    const ballType = BALL_TYPES[rung ? rung.ballIndex : s.ballIndex];
    const drill = s.mode === 'drills';
    const vsCpu = s.mode !== '2p' && !drill;
    const skill = rung ? rungSkill(rung) : ballType.cpu;
    this.sim = new MatchSim(
      ballType,
      ['PLAYER 1', rung ? rung.short : drill ? 'FEEDER' : vsCpu ? 'CPU' : 'PLAYER 2'],
      PLAYER_COLORS,
      [1, vsCpu ? skill.aimError : 1],
      rng,
    );
    this.audio = new MatchAudio(app.sound, ballType);
    if (vsCpu) this.cpu = new CpuController(this.sim.players[1], skill, rng, rung?.style);
    if (vsCpu && new URLSearchParams(location.search).has('demo')) {
      this.demoCpu = new CpuController(this.sim.players[0], BALL_TYPES[3].cpu, rng);
      this.demoCpu.onRallyStart();
    }
    this.cpu?.onRallyStart();
    if (drill) this.drill = new DrillRunner(DRILLS[s.drill], this.sim, Date.now() & 0xffff);
    this.cam.fit(VIEW_W, VIEW_H, { top: 78, bottom: 14, side: 40 });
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
    if (this.banner) this.banner.age += dt;
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }

    const sim = this.sim;
    const intents: [PlayerIntent, PlayerIntent] = [
      this.demoCpu ? this.demoCpu.think(dt, sim.world(0)) : readIntent(inp, bindingsFor(0, inp, this.twoPlayer())),
      this.drill ? NO_INTENT : this.cpu ? this.cpu.think(dt, sim.world(1)) : readIntent(inp, bindingsFor(1, inp, true)),
    ];
    for (const ev of sim.step(dt, intents)) {
      if (this.drill) {
        this.drill.onEvent(ev);
        // The feeder's rallies end with a call every ball; keep drills quiet.
        if (ev.type !== 'rallyEnd') this.audio.onEvent(ev, sim.players);
        if (ev.type === 'ball') this.effects.mark(ev.e);
        if (ev.type === 'strike') this.trail = [];
        continue;
      }
      this.onSimEvent(ev);
      this.stats.onEvent(ev);
      this.audio.onEvent(ev, sim.players);
    }
    this.audio.afterStep(dt, sim.players);
    if (this.drill) this.updateDrill(dt);

    const b = sim.ball;
    if (!b.held) {
      this.trail.push({ x: b.x, y: b.y, z: b.z });
      if (this.trail.length > TRAIL_LEN) this.trail.shift();
    }

    this.landing = this.predictLanding();

    if (sim.matchOver && sim.stateTimer <= 0) {
      this.app.go(new GameOverScene(this.app, sim.players, sim.match, sim.ballType, this.stats));
    }
  }

  private updateDrill(dt: number): void {
    const d = this.drill!;
    d.update(dt);
    const p = this.sim.players[0];
    for (const c of d.callouts) this.effects.float(p.x, 2.3, p.z, c.text, c.good ? '#5be49b' : '#ff8a7a', 22, 1.0);
    d.callouts.length = 0;
    if (d.done) {
      this.drillEnd += dt;
      if (this.drillEnd > 1.2) this.app.go(new DrillOverScene(this.app, d.def, d.score, d.maxScore));
    }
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

  private onSimEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'strike': {
        this.cpu?.onStrike(ev.player);
        this.demoCpu?.onStrike(ev.player);
        this.trail = [];
        const p = this.sim.players[ev.player];
        const label = SHOT_LABEL[ev.kind];
        this.effects.float(ev.x, ev.y + 0.5, ev.z, ev.quality >= 0.95 ? label : `${label}…`, p.color, 18, 0.8);
        if (ev.speed > HITSTOP_MIN_SPEED) this.hitstop = HITSTOP;
        break;
      }
      case 'ball':
        this.effects.mark(ev.e);
        break;
      case 'rallyEnd': {
        const winner = this.sim.players[ev.result.winner];
        const call = CALL_TEXT[ev.result.call];
        this.banner = {
          title: call,
          sub: ev.result.replay
            ? 'Play the point again'
            : ev.outcome.matchWon
              ? `${winner.name} wins the match!`
              : ev.result.call === 'STROKE'
                ? `Point to ${winner.name}: clear the ball!`
                : `Point to ${winner.name}`,
          color: ev.result.replay ? '#ffffff' : winner.color,
          age: 0,
        };
        this.effects.float(ev.at.x, ev.at.y + 0.3, ev.at.z, call, '#fff', 26, 1.2);
        if (ev.result.call === 'TIN') this.effects.shake(12);
        break;
      }
      case 'serveReady':
        this.banner = null;
        this.trail = [];
        this.cpu?.onRallyStart();
        this.demoCpu?.onRallyStart();
        break;
    }
  }

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    const { ball, players, ballType } = this.sim;
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    ctx.save();
    const sh = this.effects.shakeOffset(Math.random);
    ctx.translate(sh.x, sh.y);

    const drill = this.drill;
    const shown = drill ? [players[0]] : players;
    const recovering = drill
      ? (drill.wantsT() ? players[0] : undefined)
      : players.find((p) => p.recovering && p.id === this.sim.lastStriker);
    drawCourt(ctx, this.cam, { tColor: recovering ? recovering.color : null, time: this.time });
    if (drill) drawDrillTargets(ctx, this.cam, drill.targets(), this.time);
    this.effects.drawMarks(ctx, this.cam);
    for (const p of shown) if (p.recovering || (drill && p === recovering)) drawTArrow(ctx, this.cam, p, alpha, this.time);
    if (this.landing) drawLandingMarker(ctx, this.cam, this.landing, ballType.landingHint, this.time);
    const ballShown = !(drill && ball.held);
    drawShadows(ctx, this.cam, shown, ballShown ? ball : null, alpha);
    drawTrail(ctx, this.cam, this.trail);

    // Depth sort: further from the camera (smaller z) first.
    const items: { z: number; draw: () => void }[] = [
      ...(ballShown ? [{ z: ball.z, draw: () => drawBall(ctx, this.cam, ball, ballType, alpha, false) }] : []),
      ...shown.map((p) => ({
        z: p.z,
        draw: () => {
          const human = !(this.cpu && p.id === 1);
          const label = p.id === 0 ? 'P1' : this.cpu ? 'CPU' : 'P2';
          const showTCue = human && p.recovering && distToT(p.x, p.z) > 1.4;
          drawPlayer(ctx, this.cam, { p, label, showTCue }, alpha, this.time, p.z > ball.z);
        },
      })),
    ];
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    if (ballShown) drawBall(ctx, this.cam, ball, ballType, alpha, true);
    drawBackGlass(ctx, this.cam);
    this.effects.drawTexts(ctx, this.cam);
    ctx.restore();

    if (drill) drawDrillHud(ctx, drill, ballType);
    else drawHud(ctx, players, this.sim.match, ballType);
    if (this.sim.state === 'serve' && !drill) this.drawServePrompt(ctx);
    if (this.banner) drawBanner(ctx, this.banner, VIEW_H * 0.42);
    if (this.paused) this.drawPause(ctx);
  }

  private twoPlayer(): boolean {
    return !this.cpu && !this.drill;
  }

  private drawServePrompt(ctx: CanvasRenderingContext2D): void {
    const server = this.sim.players[this.sim.match.server];
    if (this.cpu && server.id === 1) return;
    if (server.anim) return;
    const b = bindingsFor(server.id as 0 | 1, this.app.input, this.twoPlayer());
    const a = 0.6 + 0.4 * Math.sin(this.time * 5);
    text(ctx, `${server.name} to serve`, VIEW_W / 2, 92, { size: 18, color: server.color, shadow: true, alpha: a });
    const opts = `${keysLabel(b.soft)} lob (safe)   ·   ${keysLabel(b.hard)} hard (risky)   ·   ${keyLabel(b.down)} + either: corner (tricky)`;
    text(ctx, opts, VIEW_W / 2, 118, { size: 15, color: '#fff', shadow: true, weight: '600' });
    if (b.pad >= 0 && this.app.input.padConnected(b.pad)) {
      text(ctx, 'Gamepad:  Y/△ lob   ·   X/□ hard   ·   stick down + either: corner', VIEW_W / 2, 140, { size: 13, color: '#dfe4f2', shadow: true, weight: '600' });
    }
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(6,8,16,0.7)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    roundRect(ctx, VIEW_W / 2 - 220, VIEW_H / 2 - 90, 440, 180, 16, 'rgba(18,24,42,0.95)', '#5be49b');
    text(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 35, { size: 42, weight: '900' });
    text(ctx, `ESC / Start resume  ·  Q / Back quit  ·  M sound ${this.app.sound.muted ? 'off' : 'on'}`, VIEW_W / 2, VIEW_H / 2 + 30, { size: 18, color: '#b8c0d6', weight: '600' });
  }
}
