import { Camera } from '../engine/camera';
import { ellipse, line, roundRect, text } from '../engine/draw';
import { clamp, lerp } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { PLAYER } from '../game/player';
import { RALLY_SHOTS, SERVES, SHOT_LABEL, type ShotKind } from '../game/shots';
import { CLIPS, READY_POSE, backhandPose, clipEnd, clipPose, clipStart, type Clip } from '../render/clips';
import { Clubhouse } from '../render/clubhouse';
import { drawBackdrop, drawCourt } from '../render/courtRenderer';
import { Stepper } from '../render/footwork';
import { buildSkeleton, drawRig, lerpPose, mirrorPose, stanceFeet, type Pose, type RigInput, type V3 } from '../render/rig';
import { PLAYER_COLORS, type App, type Scene } from './scene';
import { TitleScene } from './title';

const SHOTS: ShotKind[] = [...RALLY_SHOTS, ...SERVES];
/** Ready time shown either side of a clip. */
const LEAD_IN = 0.3;
const TAIL = 0.35;
const SPEEDS = [1, 0.5, 0.25, 0.1];
const ONION = [0.06, 0.12, 0.18];
type View = 'game' | 'behind' | 'side' | 'top';
const VIEWS: View[] = ['game', 'behind', 'side', 'top'];
type Mode = 'stroke' | 'footwork';

/** The footwork course: T, back corners, front corners, with a lunge pause at each corner. */
const COURSE: { x: number; z: number; pause: number }[] = [
  { x: 3.2, z: 5.6, pause: 0.5 },
  { x: 1.2, z: 8.3, pause: 0.35 },
  { x: 3.2, z: 5.6, pause: 0.4 },
  { x: 5.2, z: 1.8, pause: 0.35 },
  { x: 3.2, z: 5.6, pause: 0.4 },
  { x: 1.3, z: 1.8, pause: 0.35 },
  { x: 3.2, z: 5.6, pause: 0.4 },
  { x: 5.1, z: 8.3, pause: 0.35 },
];
const RUN_SPEED = 3.6;

/** An orthographic view centred on the figure, for close review. */
function ortho(view: Exclude<View, 'game'>, cx: number, cy: number, ppm: number): Camera {
  return {
    project(x: number, y: number, z: number) {
      if (view === 'behind') return { x: cx + x * ppm, y: cy - y * ppm, scale: ppm, depth: 100 - z };
      if (view === 'side') return { x: cx + z * ppm, y: cy - y * ppm, scale: ppm, depth: 100 + x };
      return { x: cx + x * ppm, y: cy + z * ppm, scale: ppm, depth: 100 - y };
    },
  } as unknown as Camera;
}

/**
 * Dev scene for reviewing animation (and capturing references for the art
 * brief): every stroke clip frame by frame from any side, with onion skin,
 * plus a footwork course on the stepper. Reached from the title screen with L.
 */
export class PoseLabScene implements Scene {
  private cam = new Camera();
  private club = new Clubhouse(this.cam);
  private mode: Mode = 'stroke';
  private shot = 0;
  private t = -LEAD_IN;
  private playing = true;
  private speed = 0;
  private view = 0;
  private onion = false;
  private backhand = false;
  private lefty = false;
  private time = 0;
  // Footwork course state.
  private course = { leg: 0, pos: { x: COURSE[0].x, z: COURSE[0].z }, wait: COURSE[0].pause, vx: 0, vz: 0 };
  private stepper = new Stepper();

  constructor(private app: App) {
    this.cam.fit(VIEW_W, VIEW_H, { top: 70, bottom: 60, side: 40 });
  }

  private get clip(): Clip {
    return CLIPS[SHOTS[this.shot]];
  }

  update(dt: number): void {
    const inp = this.app.input;
    this.time += dt;
    this.club.update(dt);
    if (inp.wasPressed('Escape')) this.app.go(new TitleScene(this.app));
    if (inp.wasPressed('KeyF')) this.mode = this.mode === 'stroke' ? 'footwork' : 'stroke';
    if (inp.wasPressed('KeyV')) this.view = (this.view + 1) % VIEWS.length;
    if (inp.wasPressed('KeyH')) this.lefty = !this.lefty;
    if (inp.wasPressed('KeyB')) this.backhand = !this.backhand;
    if (inp.wasPressed('KeyO')) this.onion = !this.onion;
    if (inp.wasPressed('KeyS')) this.speed = (this.speed + 1) % SPEEDS.length;
    if (inp.wasPressed('Space')) this.playing = !this.playing;
    if (inp.wasPressed('ArrowRight')) this.pick(1);
    if (inp.wasPressed('ArrowLeft')) this.pick(-1);
    // Scrub one frame (1/60 s) at a time; pauses playback.
    const scrub = (inp.wasPressed('ArrowUp') ? 1 : 0) - (inp.wasPressed('ArrowDown') ? 1 : 0);
    if (scrub !== 0) {
      this.playing = false;
      this.t = clamp(this.t + scrub / 60, clipStart(this.clip) - LEAD_IN, clipEnd(this.clip) + TAIL);
    }
    if (this.playing) {
      const span = clipEnd(this.clip) + TAIL - (clipStart(this.clip) - LEAD_IN);
      this.t += dt * SPEEDS[this.speed];
      if (this.t > clipEnd(this.clip) + TAIL) this.t -= span;
    }
    if (this.mode === 'footwork') this.runCourse(dt * SPEEDS[this.speed]);
  }

  private pick(dir: number): void {
    this.shot = (this.shot + dir + SHOTS.length) % SHOTS.length;
    this.t = clipStart(this.clip) - LEAD_IN;
  }

  /** The stroke's pose at time t: the clip, eased in from and out to the ready position. */
  private strokePose(t: number): Pose {
    const c = this.clip;
    const inW = clamp((t - (clipStart(c) - LEAD_IN)) / LEAD_IN, 0, 1);
    const outW = 1 - clamp((t - clipEnd(c)) / TAIL, 0, 1);
    let pose = clipPose(c, clamp(t, clipStart(c), clipEnd(c)));
    if (this.backhand) pose = backhandPose(mirrorPose(pose), t, c.top);
    return lerpPose(READY_POSE, pose, Math.min(inW, outW));
  }

  private runCourse(dt: number): void {
    const c = this.course;
    if (c.wait > 0) {
      c.wait -= dt;
      c.vx = c.vz = 0;
      return;
    }
    const target = COURSE[(c.leg + 1) % COURSE.length];
    const dx = target.x - c.pos.x;
    const dz = target.z - c.pos.z;
    const d = Math.hypot(dx, dz);
    const step = RUN_SPEED * dt;
    if (d <= step) {
      c.pos = { x: target.x, z: target.z };
      c.leg = (c.leg + 1) % COURSE.length;
      c.wait = target.pause;
      c.vx = c.vz = 0;
      return;
    }
    c.vx = (dx / d) * RUN_SPEED;
    c.vz = (dz / d) * RUN_SPEED;
    c.pos = { x: c.pos.x + c.vx * dt, z: c.pos.z + c.vz * dt };
  }

  render(ctx: CanvasRenderingContext2D): void {
    const view = VIEWS[this.view];
    if (view === 'game') this.club.draw(ctx);
    else drawBackdrop(ctx, VIEW_W, VIEW_H);
    const colors = { shirt: PLAYER_COLORS[this.backhand ? 1 : 0] };
    if (this.mode === 'footwork') this.drawCourse(ctx, view, colors);
    else this.drawStroke(ctx, view, colors);
    this.drawHud(ctx, view);
  }

  private camFor(view: View): Camera {
    return view === 'game' ? this.cam : ortho(view, VIEW_W / 2, view === 'top' ? VIEW_H / 2 : VIEW_H - 150, view === 'top' ? 160 : 210);
  }

  private drawStroke(ctx: CanvasRenderingContext2D, view: View, colors: { shirt: string }): void {
    const cam = this.camFor(view);
    const at = view === 'game' ? { x: 3.2, z: 6.2 } : { x: 0, z: 0 };
    if (view === 'game') drawCourt(ctx, cam, { tColor: null, time: this.time });
    else this.floor(ctx, cam, view);
    const input = (pose: Pose): RigInput => ({ x: at.x, z: at.z, facing: 0, speed: 0, runPhase: 0, anim: null, pose, lefty: this.lefty });
    // Onion skin: where the body was a moment ago.
    if (this.onion) {
      ONION.forEach((back, i) => {
        ctx.save();
        ctx.globalAlpha = 0.28 - i * 0.07;
        drawRig(ctx, cam, input(this.strokePose(this.t - back)), { shirt: '#8aa0c8' });
        ctx.restore();
      });
    }
    // Ghost ball where the clip meets it.
    const k = buildSkeleton(this.strokePose(0));
    const ghost: V3 = [this.lefty ? -k.racketHead[0] : k.racketHead[0], k.racketHead[1], k.racketHead[2]];
    const g = cam.project(at.x + ghost[0], ghost[1], at.z + ghost[2]);
    ellipse(ctx, g.x, g.y, Math.max(3, 0.04 * g.scale), Math.max(3, 0.04 * g.scale), 'rgba(255,210,58,0.55)', '#ffd23a', 1.5);
    drawRig(ctx, cam, input(this.strokePose(this.t)), colors);
    this.drawTimeline(ctx);
  }

  private floor(ctx: CanvasRenderingContext2D, cam: Camera, view: View): void {
    if (view === 'top') {
      for (let i = -3; i <= 3; i++) {
        line(ctx, cam.project(i * 0.5, 0, -1.6), cam.project(i * 0.5, 0, 1.6), 'rgba(255,255,255,0.06)', 1);
        line(ctx, cam.project(-1.6, 0, i * 0.5), cam.project(1.6, 0, i * 0.5), 'rgba(255,255,255,0.06)', 1);
      }
      const front = cam.project(0, 0, -1.6);
      text(ctx, 'front wall ↑', front.x, front.y - 12, { size: 12, color: '#9aa4bf' });
      return;
    }
    line(ctx, cam.project(-2, 0, view === 'side' ? -2 : 0), cam.project(2, 0, view === 'side' ? 2 : 0), '#556079', 2);
    if (view === 'side') {
      const p = cam.project(0, 0, -1.6);
      text(ctx, '← front wall', p.x, p.y + 18, { size: 12, color: '#9aa4bf' });
    }
  }

  /** Clip timeline: keys as ticks (contact highlighted), the playhead, and the top-of-backswing hold. */
  private drawTimeline(ctx: CanvasRenderingContext2D): void {
    const c = this.clip;
    const t0 = clipStart(c) - LEAD_IN;
    const t1 = clipEnd(c) + TAIL;
    const x0 = 120;
    const x1 = VIEW_W - 120;
    const y = VIEW_H - 64;
    const X = (t: number) => lerp(x0, x1, (t - t0) / (t1 - t0));
    roundRect(ctx, x0 - 10, y - 16, x1 - x0 + 20, 32, 8, 'rgba(10,14,26,0.75)');
    line(ctx, { x: x0, y }, { x: x1, y }, '#556079', 2);
    for (const key of c.keys) {
      const isContact = key.t === 0;
      line(ctx, { x: X(key.t), y: y - (isContact ? 11 : 7) }, { x: X(key.t), y: y + (isContact ? 11 : 7) }, isContact ? '#ffd23a' : '#9aa4bf', isContact ? 3 : 2);
    }
    text(ctx, 'top', X(c.top), y - 22, { size: 11, color: '#9aa4bf' });
    text(ctx, 'contact', X(0), y - 22, { size: 11, color: '#ffd23a' });
    line(ctx, { x: X(this.t), y: y - 13 }, { x: X(this.t), y: y + 13 }, '#5be49b', 3);
    text(ctx, `${this.t >= 0 ? '+' : ''}${Math.round(this.t * 1000)} ms`, X(this.t), y + 26, { size: 11, color: '#5be49b', weight: '700' });
  }

  private drawCourse(ctx: CanvasRenderingContext2D, view: View, colors: { shirt: string }): void {
    const c = this.course;
    const game = view === 'game';
    const cam = game ? this.cam : this.camFor(view);
    if (game) drawCourt(ctx, cam, { tColor: '#5be49b', time: this.time });
    else this.floor(ctx, cam, view);
    const facing = Math.hypot(c.vx, c.vz) > 0.3 ? clamp(Math.atan2(c.vx, -c.vz), -PLAYER.maxRunTurn, PLAYER.maxRunTurn) : 0;
    const x = game ? c.pos.x : 0;
    const z = game ? c.pos.z : 0;
    const base: RigInput = { x: c.pos.x, z: c.pos.z, facing, speed: Math.hypot(c.vx, c.vz), vx: c.vx, vz: c.vz, runPhase: 0, anim: null, lefty: this.lefty };
    // The stepper works in court space; the close views draw the result at the origin.
    const feet = this.stepper.update(1 / 60, { x: c.pos.x, z: c.pos.z, facing, vx: c.vx, vz: c.vz }, stanceFeet(base));
    drawRig(ctx, cam, { ...base, x, z, feet: { L: feet.L, R: feet.R }, hop: feet.hop, gait: feet.gait }, colors);
  }

  private drawHud(ctx: CanvasRenderingContext2D, view: View): void {
    roundRect(ctx, 14, 10, VIEW_W - 28, 52, 10, 'rgba(10,14,26,0.8)');
    text(ctx, 'POSE LAB', 34, 36, { size: 18, align: 'left', color: '#5be49b' });
    const title = this.mode === 'footwork' ? 'FOOTWORK COURSE' : `◀ ${SHOT_LABEL[SHOTS[this.shot]]} ▶`;
    text(ctx, title, VIEW_W / 2 - 100, 36, { size: 22 });
    const tags = [
      view.toUpperCase(),
      this.lefty ? 'LEFT-HANDED' : 'right-handed',
      this.mode === 'stroke' ? (this.backhand ? 'backhand' : 'forehand') : '',
      `${SPEEDS[this.speed]}×`,
      this.playing ? 'playing' : 'paused',
      this.onion ? 'onion skin' : '',
    ].filter(Boolean);
    text(ctx, tags.join('  ·  '), VIEW_W - 34, 36, { size: 13, align: 'right', color: '#9aa4bf', weight: '600' });
    text(ctx, '←→ shot  ·  SPACE play/pause  ·  ↑↓ scrub a frame  ·  S speed  ·  V view  ·  O onion skin  ·  B backhand  ·  H left/right-handed  ·  F footwork  ·  ESC back', VIEW_W / 2, VIEW_H - 18, { size: 12, color: '#dfe4f2', weight: '600', shadow: true });
  }
}
