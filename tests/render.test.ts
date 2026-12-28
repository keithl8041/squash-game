// Renders the game to PNG files in renders/ (git-ignored), for reviewing
// animation without a browser. Skipped unless RENDER is set:
//   RENDER=1 npx vitest run tests/render.test.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import type { Camera } from '../src/engine/camera';
import { Stepper } from '../src/render/footwork';
import { RACQUETS, drawRacquet } from '../src/render/racquet';
import { drawRig, stanceFeet, SWING_TIMELINE, type RigInput } from '../src/render/rig';
import type { ShotAnim } from '../src/game/player';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { arrivals, nearest } from '../src/game/timing';
import type { ActKind } from '../src/game/reactions';
import { SERVES, RALLY_SHOTS, type ShotKind } from '../src/game/shots';
import { asCtx, RasterContext } from './tools/raster';
import { CLIPS, backhandPose, clipPose, type Clip } from '../src/render/clips';
import { mirrorPose } from '../src/render/rig';
import { Camera as GameCamera } from '../src/engine/camera';
import { mulberry32 } from '../src/engine/math';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl, stepWith, type Controller } from '../src/game/controllers';
import { predictContact } from '../src/render/contact';
import { rigInputFor } from '../src/render/entityRenderer';
import { drawCourt } from '../src/render/courtRenderer';
import { Clubhouse } from '../src/render/clubhouse';
import { CourtWear, cleanCourt } from '../src/render/wear';
import { VIEW_H, VIEW_W } from '../src/engine/view';
import { DT, newSim } from './headless';
import { Input } from '../src/engine/input';
import { PoseLabScene } from '../src/scenes/poseLab';
import { TitleScene } from '../src/scenes/title';
import { MatchScene } from '../src/scenes/match';
import { SetupScene } from '../src/scenes/setup';
import { OnlineSession } from '../src/net/session';
import type { ServerMsg } from '../src/net/protocol';
import { KingNet } from './tools/kingNet';
import { DEFAULT_OPTIONS } from '../src/game/options';
import type { App, Scene } from '../src/scenes/scene';
import type { SoundEngine } from '../src/audio/engine';

const RENDER = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.RENDER;
const OUT = 'renders';

type View = 'behind' | 'side' | 'top';

/** An orthographic stand-in for the game camera, centred on (cx, cy) at `ppm` pixels per metre. */
function orthoCam(view: View, cx: number, cy: number, ppm: number): Camera {
  return {
    project(x: number, y: number, z: number) {
      if (view === 'behind') return { x: cx + x * ppm, y: cy - y * ppm, scale: ppm, depth: 100 - z };
      if (view === 'side') return { x: cx + z * ppm, y: cy - y * ppm, scale: ppm, depth: 100 + x };
      return { x: cx + x * ppm, y: cy + z * ppm, scale: ppm, depth: 100 - y };
    },
  } as unknown as Camera;
}

/** The moments of a shot worth looking at: end of preparation, through contact, to the end of the follow-through. */
const MOMENTS: { label: string; anim: (kind: ShotKind, side: 1 | -1) => ShotAnim }[] = [
  { label: 'prep', anim: (kind, side) => ({ kind, side, phase: 'prep', t: 0.3, contactY: 1 }) },
  { label: 'swing', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.contact * 0.5, contactY: 0.9 }) },
  { label: 'contact', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.contact, contactY: 0.9 }) },
  { label: 'follow', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.follow * 0.6, contactY: 0.9 }) },
  { label: 'end', anim: (kind, side) => ({ kind, side, phase: 'swing', t: SWING_TIMELINE.follow, contactY: 0.9 }) },
];

const ROWS: { kind: ShotKind; side: 1 | -1; lefty?: boolean }[] = [
  ...RALLY_SHOTS.map((kind) => ({ kind, side: 1 as const })),
  { kind: 'drive', side: -1 },
  { kind: 'drop', side: -1 },
  { kind: 'drive', side: 1, lefty: true },
  ...SERVES.map((kind) => ({ kind, side: 1 as const })),
];

function save(name: string, r: RasterContext): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, r.png());
}

/** One player per cell: rows of shots, columns of moments. */
function sheet(view: View, rows = ROWS): RasterContext {
  const cw = 170;
  const ch = view === 'top' ? 170 : 210;
  const r = new RasterContext(cw * MOMENTS.length, ch * rows.length, '#1b2236');
  const ctx = asCtx(r);
  rows.forEach((row, j) => {
    MOMENTS.forEach((m, i) => {
      // Floor line and a body-height guide.
      ctx.fillStyle = (i + j) % 2 ? '#202a42' : '#1d263c';
      ctx.fillRect(i * cw, j * ch, cw, ch);
      const cx = i * cw + cw / 2;
      const cy = view === 'top' ? j * ch + ch / 2 : j * ch + ch - 18;
      if (view !== 'top') {
        ctx.fillStyle = '#556079';
        ctx.fillRect(i * cw + 8, cy, cw - 16, 2);
      }
      const inp: RigInput = { x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: m.anim(row.kind, row.side), lefty: row.lefty };
      drawRig(ctx, orthoCam(view, cx, cy, 90), inp, { shirt: '#3d8bff' });
    });
  });
  return r;
}

/** A clip strip: the stroke at these times (s from contact), behind and side views stacked. */
const CLIP_TIMES = [-0.45, -0.25, -0.15, -0.07, -0.03, 0, 0.03, 0.08, 0.17, 0.3];

function clipSheet(clips: [string, Clip][], backhand = false): RasterContext {
  const cw = 130;
  const ch = 190;
  const views: View[] = ['behind', 'side', 'top'];
  const r = new RasterContext(cw * CLIP_TIMES.length, ch * views.length * clips.length, '#1b2236');
  const ctx = asCtx(r);
  clips.forEach(([, clip], c) => {
    views.forEach((view, v) => {
      const row = c * views.length + v;
      CLIP_TIMES.forEach((t, i) => {
        ctx.fillStyle = (i + row) % 2 ? '#202a42' : '#1d263c';
        ctx.fillRect(i * cw, row * ch, cw, ch);
        if (t === 0) {
          ctx.fillStyle = 'rgba(255,210,58,0.18)';
          ctx.fillRect(i * cw, row * ch, cw, ch);
        }
        const cx = i * cw + cw / 2;
        const cy = view === 'top' ? row * ch + ch / 2 : row * ch + ch - 16;
        const pose = backhand ? backhandPose(mirrorPose(clipPose(clip, t)), t, clip.top) : clipPose(clip, t);
        const inp: RigInput = { x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: null, pose };
        drawRig(ctx, orthoCam(view, cx, cy, 75), inp, { shirt: '#3d8bff' });
      });
    });
  });
  return r;
}

/**
 * Real hits from a CPU match, as the game draws them: frames from before to
 * after each strike through the game camera, cropped round the hitter.
 */
function hitStrips(count: number, ball = 2): RasterContext {
  const type = BALL_TYPES[ball];
  const rng = mulberry32(23);
  const sim = newSim(type, rng);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
  const cam = new GameCamera();
  cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
  type Frame = { inp: RigInput; ball: [number, number, number]; color: string };
  const history: Frame[][] = [];
  const strips: { frames: Frame[][]; player: number; kind: string }[] = [];
  let pending: { at: number; player: number; kind: string } | null = null;
  for (let t = 0; t < 400 && strips.length < count; t += DT) {
    const events = stepWith(sim, cpus, DT);
    history.push(sim.players.map((p) => ({
      // Copied: the player's shot state changes every step.
      inp: structuredClone(rigInputFor(p, p.anim?.phase === 'prep' && !p.dive ? predictContact(sim.ball, sim.referee, p) : null, p.x, p.z, t)),
      ball: [sim.ball.x, sim.ball.y, sim.ball.z],
      color: p.color,
    })));
    for (const ev of events) if (ev.type === 'strike' && !pending && !ev.kind.endsWith('Serve')) pending = { at: history.length - 1, player: ev.player, kind: ev.kind };
    if (pending && history.length - 1 - pending.at >= 30) {
      strips.push({ frames: history.slice(pending.at - 36, pending.at + 31), player: pending.player, kind: pending.kind });
      pending = null;
    }
  }
  const offsets = [-36, -24, -15, -9, -5, -2, 0, 3, 8, 15, 22, 30];
  const cw = 150;
  const ch = 200;
  const r = new RasterContext(cw * offsets.length, ch * strips.length, '#1b2236');
  const ctx = asCtx(r);
  strips.forEach((st, j) => {
    offsets.forEach((o, i) => {
      const f = st.frames[36 + o];
      if (!f) return;
      const me = f[st.player];
      const at = cam.project(me.inp.x, 1, me.inp.z);
      // About 75 px per metre, whatever the depth.
      const zoom = 75 / at.scale;
      ctx.save();
      ctx.translate(i * cw, j * ch);
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      ctx.clip();
      ctx.fillStyle = o === 0 ? '#3a3524' : '#202a42';
      ctx.fillRect(0, 0, cw, ch);
      ctx.translate(cw / 2 - at.x * zoom, ch * 0.55 - at.y * zoom);
      ctx.scale(zoom, zoom);
      drawCourt(ctx, cam, { tColor: null, time: 0 });
      for (const pl of f) drawRig(ctx, cam, pl.inp, { shirt: pl.color });
      const b = cam.project(me.ball[0], me.ball[1], me.ball[2]);
      ctx.fillStyle = '#ffd23a';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, 3, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  });
  return r;
}

/** The Pose Lab screen after these key presses, run for `seconds`. */
/** The title screen with its demo match a little way in. */
function titleShot(seconds: number): RasterContext {
  const input = new Input({ addEventListener() {} } as unknown as Pick<Window, 'addEventListener'>);
  const app = {
    input,
    sound: { play() {}, say() {}, muted: false } as unknown as SoundEngine,
    settings: { mode: '1p', ballIndex: 0, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
    options: { ...DEFAULT_OPTIONS, warmUp: false },
    seed: 9,
    go(_: Scene) {},
  } as App;
  const title = new TitleScene(app);
  for (let t = 0; t < seconds; t += 1 / 120) {
    title.update(1 / 120);
    input.endStep();
  }
  const r = new RasterContext(1280, 720);
  title.render(asCtx(r), 0.5);
  return r;
}

function poseLabShot(keys: string[], seconds: number): RasterContext {
  const listeners: Record<string, (e: unknown) => void> = {};
  const input = new Input({ addEventListener: (t: string, cb: (e: unknown) => void) => (listeners[t] = cb) } as unknown as Pick<Window, 'addEventListener'>);
  const app = {
    input,
    sound: { play() {}, say() {} } as unknown as SoundEngine,
    settings: { mode: '1p', ballIndex: 0, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
    options: { ...DEFAULT_OPTIONS, warmUp: false },
    go(_: Scene) {},
  } as App;
  const lab = new PoseLabScene(app);
  for (const k of keys) {
    listeners.keydown({ code: k, repeat: false, preventDefault() {} });
    listeners.keyup({ code: k });
    lab.update(1 / 120);
    input.endStep();
  }
  for (let t = 0; t < seconds; t += 1 / 120) {
    lab.update(1 / 120);
    input.endStep();
  }
  const r = new RasterContext(1280, 720);
  lab.render(asCtx(r));
  return r;
}

/** A player running, every few frames through the game camera: does it look like legs moving? */
function runStrip(): RasterContext {
  const type = BALL_TYPES[2];
  const rng = mulberry32(29);
  const sim = newSim(type, rng);
  const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
  const cam = new GameCamera();
  cam.fit(1280, 720, { top: 78, bottom: 14, side: 40 });
  const frames: { inp: RigInput; color: string }[] = [];
  let running = 0;
  for (let t = 0; t < 120 && frames.length < 24; t += DT) {
    stepWith(sim, cpus, DT);
    const p = sim.players[1];
    const inp = structuredClone(rigInputFor(p, null, p.x, p.z, t));
    const fast = Math.hypot(p.vx, p.vz) > 3;
    running = fast ? running + 1 : 0;
    // Every 3rd frame (40 Hz) once it's been running a moment.
    if (running > 10 && running % 3 === 0) frames.push({ inp, color: p.color });
  }
  const cw = 150;
  const ch = 210;
  const cols = 12;
  const r = new RasterContext(cw * cols, ch * Math.ceil(frames.length / cols), '#1b2236');
  const ctx = asCtx(r);
  frames.forEach((f, i) => {
    const at = cam.project(f.inp.x, 1, f.inp.z);
    const zoom = 75 / at.scale;
    ctx.save();
    ctx.translate((i % cols) * cw, Math.floor(i / cols) * ch);
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.clip();
    ctx.translate(cw / 2 - at.x * zoom, ch * 0.55 - at.y * zoom);
    ctx.scale(zoom, zoom);
    drawCourt(ctx, cam, { tColor: null, time: 0 });
    drawRig(ctx, cam, f.inp, { shirt: f.color });
    ctx.restore();
  });
  return r;
}

/** Running form close up: a steady run through the stepper, from the side, behind and in front; then every racquet. */
function formSheet(): RasterContext {
  const cw = 180;
  const ch = 260;
  const cols = 9;
  const r = new RasterContext(cw * cols, ch * 4, '#caa06a');
  const ctx = asCtx(r);
  const stepper = new Stepper();
  const v = 4.2;
  const frames: RigInput[] = [];
  for (let i = 0; i < 90; i++) {
    const base: RigInput = { x: 0, z: -v * i * DT, facing: 0, speed: v, vx: 0, vz: -v, runPhase: 0, anim: null };
    const feet = stepper.update(DT, { x: 0, z: base.z, facing: 0, vx: 0, vz: -v }, stanceFeet(base));
    if (i >= 45 && (i - 45) % 4 === 0 && frames.length < cols) frames.push({ ...base, z: 0, feet: { L: feet.L, R: feet.R }, gait: feet.gait });
  }
  (['side', 'behind'] as View[]).forEach((view, j) =>
    frames.forEach((f, i) => drawRig(ctx, orthoCam(view, cw * (i + 0.5), ch * (j + 1) - 20, 125), f, { shirt: '#3d8bff' })));
  RACQUETS.forEach((racquet, i) => {
    const still: RigInput = { x: 0, z: 0, facing: 0, speed: 0, runPhase: 0, anim: null };
    drawRig(ctx, orthoCam('behind', cw * (i + 0.5), ch * 3 - 20, 125), still, { shirt: '#ff7a2f', racquet });
    drawRacquet(ctx, (p) => ({ x: cw * (i + 0.5) + p[0] * 330, y: ch * 4 - 40 - p[1] * 330, scale: 330 }), [0, 0, 0], [0, 1, 0], [1, 0, 0], racquet);
  });
  return r;
}

/** The court after a few bot matches: rubber on the walls from every hard hit, sweat where they dived. */
function wornCourt(matches: number): RasterContext {
  cleanCourt(true);
  const cam = new GameCamera();
  cam.fit(VIEW_W, VIEW_H, { top: 78, bottom: 14, side: 40 });
  const wear = new CourtWear(cam);
  for (let m = 0; m < matches; m++) {
    const type = BALL_TYPES[2];
    const rng = mulberry32(40 + m);
    const sim = newSim(type, rng);
    const cpus: [Controller, Controller] = [new CpuControl(sim, 0, type.cpu, rng), new CpuControl(sim, 1, type.cpu, rng)];
    for (let t = 0; t < 400 && !sim.matchOver; t += DT) {
      for (const ev of stepWith(sim, cpus, DT)) if (ev.type === 'ball') wear.hit(ev.e);
    }
  }
  wear.sweat(1.2, 6.2, -0.8, -0.6);
  wear.sweat(5.1, 7.4, 1, 0);
  const r = new RasterContext(VIEW_W, VIEW_H, '#1b2236', 1);
  const ctx = asCtx(r);
  drawCourt(ctx, cam, { tColor: null, time: 0 });
  wear.drawWalls(ctx);
  wear.drawFloor(ctx);
  return r;
}

/** The club around the court `seconds` in, with or without a point just won. */
function clubShot(seconds: number, cheering: boolean): RasterContext {
  const cam = new GameCamera();
  cam.fit(VIEW_W, VIEW_H, { top: 24, bottom: 8, side: 40 });
  const club = new Clubhouse(cam);
  club.update(seconds);
  if (cheering) {
    club.cheer();
    club.update(0.7);
  }
  const r = new RasterContext(VIEW_W, VIEW_H);
  club.draw(asCtx(r));
  drawCourt(asCtx(r), cam, { tColor: null, time: 0 });
  return r;
}

/** Between games: a drink and a towel by the back wall. */
function breakShots(): void {
  const input = new Input({ addEventListener() {} } as unknown as Pick<Window, 'addEventListener'>);
  const app = {
    input,
    sound: { play() {}, say() {}, muted: false } as unknown as SoundEngine,
    settings: { mode: '1p', ballIndex: 1, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
    options: { ...DEFAULT_OPTIONS, warmUp: false, gamesToWin: 2 },
    seed: 6,
    go(_: Scene) {},
  } as App;
  const scene = new MatchScene(app);
  const { sim } = scene;
  sim.match.scores = [10, 4];
  const s = sim as unknown as { endRally(r: object, at: object): never; queued: unknown[] };
  s.queued.push(s.endRally({ winner: 0, loser: 1, call: 'NOT UP' }, { surface: 'floor', out: false, x: 3, y: 0, z: 5, speed: 0 }));
  sim.ball.held = false;
  sim.ball.set(3, 0.5, 5);
  for (const p of sim.players) p.handAt = null;
  let n = 0;
  for (let i = 0; i < 120 * 9; i++) {
    scene.update(DT);
    input.endStep();
    if (i % 2 === 0) scene.render(asCtx(new RasterContext(8, 8)), 1);
    const t = sim.players[0].act?.t ?? 0;
    if (['drink', 'towel'].includes(sim.players[0].act?.kind ?? '') && [0.5, 1.3].some((at) => t >= at && t - DT < at)) {
      const r = new RasterContext(1280, 720);
      scene.render(asCtx(r), 1);
      save(`break-${n++}`, r);
    }
  }
}

/** Before a match: hitting, then the racquet spun and read. */
function warmUpShots(): void {
  const input = new Input({ addEventListener() {} } as unknown as Pick<Window, 'addEventListener'>);
  const app = {
    input,
    sound: { play() {}, say() {}, muted: false } as unknown as SoundEngine,
    settings: { mode: '1p', ballIndex: 1, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
    options: { ...DEFAULT_OPTIONS },
    seed: 6,
    go(_: Scene) {},
  } as App;
  const scene = new MatchScene(app);
  const mode = (scene as unknown as { mode: { t: number; stage?: string; stageT: number } }).mode;
  const shot = (name: string) => {
    const r = new RasterContext(1280, 720);
    scene.render(asCtx(r), 1);
    save(name, r);
  };
  const until = (done: () => boolean) => {
    for (let i = 0; i < 120 * 20 && !done(); i++) {
      scene.update(DT);
      input.endStep();
      // Keep the feet stepping as they would.
      if (i % 2 === 0) scene.render(asCtx(new RasterContext(8, 8)), 1);
    }
  };
  until(() => scene.sim.state === 'rally' && scene.sim.ball.z < 2);
  shot('warm-hit');
  mode.t = 44;
  until(() => mode.stage === 'call' && mode.stageT > 0.5);
  shot('warm-call');
  input.press('ArrowUp');
  until(() => mode.stage === 'spin' && mode.stageT > 0.6);
  shot('warm-spin');
  until(() => mode.stage === 'result' && mode.stageT > 0.5);
  shot('warm-result');
}

/** Under a lob in a real match: the ring filling, full, and the ball on its way. */
function powerShots(): void {
  const input = new Input({ addEventListener() {} } as unknown as Pick<Window, 'addEventListener'>);
  const app = {
    input,
    sound: { play() {}, say() {}, muted: false } as unknown as SoundEngine,
    settings: { mode: '2p', ballIndex: 1, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
    options: { ...DEFAULT_OPTIONS, warmUp: false },
    seed: 6,
    go(_: Scene) {},
  } as App;
  const shot = (name: string, scene: Scene) => {
    const r = new RasterContext(1280, 720);
    scene.render(asCtx(r), 1);
    save(name, r);
  };
  shot('setup-timing', new SetupScene(app));
  shot('setup-direction', new SetupScene({ ...app, options: { ...app.options, shotControl: 'direction' } } as App));
  const scene = new MatchScene(app);
  const { sim } = scene;
  sim.state = 'rally';
  sim.players[0].place(1.6, 6.4);
  sim.players[1].place(3.4, 5.4);
  sim.ball.held = false;
  sim.ball.set(3.2, 1.2, 5.5);
  (sim as unknown as { launchAt(s: unknown, e: number): void }).launchAt({ kind: 'aim', xLand: 1.1, zLand: 5.4, ty: 3.6, err: 0 }, 0);
  sim.referee.onStrike(1, false);
  const hold: PlayerIntent = { ...NO_INTENT, hold: { hard: true, soft: false } };
  let after = -1;
  const done = new Set<string>();
  const once = (name: string) => !done.has(name) && (done.add(name), shot(name, scene));
  let t = 0;
  scene.controllers[0].think = () => {
    const p = sim.players[0];
    const n = nearest(arrivals(sim.ball, sim.referee, p));
    if (p.charged() === 1 && n && n.off >= 0) return NO_INTENT;
    return t < DT * 1.5 ? { ...hold, hard: true } : hold;
  };
  for (; t < 4 && after < 30; t += DT) {
    scene.update(DT);
    const p = sim.players[0];
    if (p.charged() > 0.6 && p.charged() < 1) once('power-charging');
    const n = nearest(arrivals(sim.ball, sim.referee, p));
    if (p.charged() === 1 && n && n.off > -0.05) once('power-ready');
    if (sim.lastStriker === 0 && after++ === 24) once('power-hit');
  }
}

/** King of the Court through the real match screen: in a rally, then through the first changeover, and the setup screen. */
function kingShots(): void {
  const input = new Input({ addEventListener() {} } as unknown as Pick<Window, 'addEventListener'>);
  const net = new KingNet(0.03, 6);
  const app = {
    input,
    sound: { play() {}, say() {}, muted: false } as unknown as SoundEngine,
    settings: { mode: 'online', ballIndex: 1, rung: 0, drill: 0, devices: ['arrows', 'wasd'], lefty: [false, false] },
    options: { ...DEFAULT_OPTIONS, warmUp: false },
    seed: 6,
    go(_: Scene) {},
  } as App;
  const shot = (name: string, scene: Scene) => {
    const r = new RasterContext(1280, 720);
    scene.render(asCtx(r), 1);
    save(name, r);
  };
  shot('king-setup', new SetupScene(app));
  // You and three more people.
  const links = Array.from({ length: 4 }, () => net.connect());
  for (let i = 0; i < 10; i++) net.step(DT);
  const start = links[0].take().find((m) => m.t === 'start')!;
  const session = new OnlineSession(start as Extract<ServerMsg, { t: 'start' }>, (m) => links[0].send(m));
  const scene = new MatchScene(app, { session, socket: links[0] });
  let since = -1;
  let n = 0;
  for (let i = 0; i < 120 * 60 && n < 7; i++) {
    if (scene.sim.state === 'serve' && scene.sim.match.server === 0 && (i % 240 === 0 || i % 240 === 116)) input.press('Period');
    net.step(DT);
    scene.update(DT);
    input.endStep();
    if (i === 120 * 3) shot('king-serve', scene);
    if (scene.sim.king!.leaving !== null && since < 0) since = i;
    if (since >= 0 && (i - since) % 75 === 60) shot(`king-swap-${n++}`, scene);
  }
}

/** Every gesture at four moments, from in front (as the camera sees a player who has turned round) and from the side. */
function gestureSheet(lefty = false): RasterContext {
  const kinds: ActKind[] = ['fist', 'bigFist', 'headDown', 'strings', 'applaud', 'argue', 'shrug', 'slump', 'armsUp', 'despair', 'shake', 'swap', 'scoop', 'throw', 'catch', 'bounce', 'stretch', 'lunge', 'glance', 'glanceR', 'check', 'tapShoe', 'loosen', 'toes', 'twirl', 'tug', 'brow', 'lace'];
  const [cw, ch] = [125, 185];
  const r = new RasterContext(cw * 8, ch * kinds.length, '#1b2236');
  const ctx = asCtx(r);
  kinds.forEach((kind, j) => [0.1, 0.25, 0.4, 0.7].forEach((t, i) => (['behind', 'side'] as View[]).forEach((view, v) => {
    const facing = view === 'behind' && !['scoop', 'throw', 'catch', 'bounce'].includes(kind) ? Math.PI : 0;
    const inp: RigInput = { x: 0, z: 0, facing, speed: 0, runPhase: 0, anim: null, lefty, act: { kind, t, prev: null }, ...(kind === 'bounce' ? { stringsAt: [0.4, 0.65, -0.37] as [number, number, number] } : {}) };
    drawRig(ctx, orthoCam(view, cw * (i * 2 + v + 0.5), ch * (j + 1) - 14, 72), inp, { shirt: '#3d8bff' });
  })));
  return r;
}

/** A point ending with player `fetcher` by the ball: through the game camera until the serve, then the bounce and the throw. */
function fetchStrip(lefty = false, matchPoint = false): RasterContext {
  const sim = newSim(BALL_TYPES[2], mulberry32(3));
  if (matchPoint) sim.match.scores = [4, 10];
  sim.state = 'rally';
  sim.ball.held = false;
  sim.players[0].place(1.8, 3.4);
  sim.players[1].place(4.6, 7.4);
  sim.players.forEach((p) => (p.lefty = lefty));
  sim.ball.set(1.4, 0.3, 2.2, 0.3, 1, 0.4);
  (sim as unknown as { endRally(r: unknown, at: unknown): unknown }).endRally({ winner: 1, loser: 0, call: 'STROKE' }, { surface: 'floor', out: false, x: 0, y: 0, z: 0, speed: 0 });
  const cam = new GameCamera();
  cam.fit(1280, 720, { top: 24, bottom: 8, side: 40 });
  const [cw, ch, cols, rows] = [420, 260, 4, 7];
  const r = new RasterContext(cw * cols, ch * rows, '#1b2236');
  const ctx = asCtx(r);
  for (let i = 0; i < cols * rows * 24; i++) {
    const inputs = sim.players.map((p) => rigInputFor(p, null, p.x, p.z, i * DT));
    if (i % 24 === 0) {
      const k = i / 24;
      ctx.save();
      ctx.translate((k % cols) * cw, Math.floor(k / cols) * ch);
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      ctx.clip();
      ctx.scale(0.62, 0.62);
      ctx.translate(-300, -300);
      drawCourt(ctx, cam, { tColor: null, time: 0 });
      inputs.map((inp, n) => ({ inp, color: sim.players[n].color })).sort((a, b) => a.inp.z - b.inp.z).forEach((q) => drawRig(ctx, cam, q.inp, { shirt: q.color }));
      const b = cam.project(sim.ball.x, sim.ball.y, sim.ball.z);
      ctx.fillStyle = '#ff2ad4';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, 5, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    sim.step(DT, [NO_INTENT, NO_INTENT]);
  }
  return r;
}

describe.skipIf(!RENDER)('render', () => {
  it('gestures, and fetching the ball', () => {
    save('gestures', gestureSheet());
    save('gestures-lefty', gestureSheet(true));
    save('fetch', fetchStrip());
    save('fetch-lefty', fetchStrip(true));
    save('match-end', fetchStrip(false, true));
  });

  it('a running player, through the game camera', () => {
    save('run', runStrip());
  });

  it('running form and racquets, close up', () => {
    save('form', formSheet());
  });

  it('court wear: a fresh session and after a few matches', () => {
    save('wear-seeded', wornCourt(0));
    save('wear-3-matches', wornCourt(3));
  });

  it('the club around the court: quiet, and as a point is won', () => {
    save('club-quiet', clubShot(3, false));
    save('club-cheer', clubShot(9, true));
  });

  it('King of the Court: a rally with people waiting, and a changeover', () => {
    kingShots();
  });

  it('a power kill: charging, ready, and just hit; and the setup screens', () => {
    powerShots();
  });

  it('the warm-up, and the racquet spin', () => {
    warmUpShots();
  });

  it('the next booking at the glass', () => {
    const cam = new GameCamera();
    cam.fit(1280, 720, { top: 24, bottom: 8, side: 40 });
    const club = new Clubhouse(cam);
    const shot = (name: string) => {
      const r = new RasterContext(1280, 720);
      club.draw(asCtx(r));
      drawCourt(asCtx(r), cam, { tColor: null, time: 0 });
      save(name, r);
    };
    const run = (s: number) => { for (let t = 0; t < s; t += DT) club.update(DT); };
    club.booking.getUp();
    run(1.2);
    shot('booking-up');
    run(3);
    club.booking.knock();
    run(0.33);
    shot('booking-knock');
  });

  it('the break between games', () => {
    breakShots();
  });

  it('title screen demo', () => {
    save('title-demo-a', titleShot(14));
    save('title-demo-b', titleShot(31));
  });

  it('pose lab screens', () => {
    save('lab-game', poseLabShot([], 0.55));
    save('lab-side-onion', poseLabShot(['KeyV', 'KeyV', 'KeyO'], 0.62));
    save('lab-behind-backhand-lefty', poseLabShot(['KeyV', 'KeyB', 'KeyH', 'ArrowRight'], 0.6));
    save('lab-footwork', poseLabShot(['KeyF'], 1.6));
  });

  it('real hits from a match, through the game camera', () => {
    save('hits', hitStrips(8));
  });

  it('stroke clips: each clip through time, from behind, the side and above', () => {
    for (const [name, clip] of Object.entries(CLIPS)) save(`clip-${name}`, clipSheet([[name, clip]]));
    save('clip-drive-backhand', clipSheet([['drive', CLIPS.drive]], true));
    save('clip-drop-backhand', clipSheet([['drop', CLIPS.drop]], true));
  });

  it('pose sheets: every shot, from behind, the side and above', () => {
    for (const view of ['behind', 'side', 'top'] as View[]) save(`poses-${view}`, sheet(view));
  });
});
