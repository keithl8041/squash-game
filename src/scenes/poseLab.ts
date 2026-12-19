import { Camera } from '../engine/camera';
import { ellipse, roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { PLAYER, strideFor, type ShotAnim } from '../game/player';
import { RALLY_SHOTS, SERVES, SHOT_LABEL, type ShotKind } from '../game/shots';
import { drawBackdrop, drawCourt } from '../render/courtRenderer';
import { SWING_TIMELINE, drawRig } from '../render/rig';
import { PLAYER_COLORS, type App, type Scene } from './scene';
import { TitleScene } from './title';

const SHOTS: ShotKind[] = [...RALLY_SHOTS, ...SERVES];
const IDLE = 0.5;
const PREP = 0.4;
const TAIL = 0.4;
const LOOP = IDLE + PREP + PLAYER.swingVisTime + TAIL;

type Hold = null | 'prep' | 'contact' | 'follow';

/** Figures on court: forehand/backhand, near (back court) and far (front court). */
const FIGURES: { x: number; z: number; side: 1 | -1 }[] = [
  { x: 1.7, z: 7.4, side: 1 },
  { x: 4.7, z: 7.4, side: -1 },
  { x: 2.2, z: 3.0, side: 1 },
  { x: 4.2, z: 3.0, side: -1 },
];

/**
 * Dev scene for reviewing the rig's shot poses (and capturing references for
 * the sprite brief). Reached from the title screen with L.
 */
export class PoseLabScene implements Scene {
  private cam = new Camera();
  private shot = 0;
  private t = 0;
  private slow = false;
  private hold: Hold = null;
  private running = false;
  private diving = false;
  private time = 0;

  constructor(private app: App) {
    this.cam.fit(VIEW_W, VIEW_H, { top: 70, bottom: 14, side: 40 });
  }

  update(dt: number): void {
    const inp = this.app.input;
    this.time += dt;
    if (inp.wasPressed('ArrowRight', 'KeyD')) this.pick(1);
    if (inp.wasPressed('ArrowLeft', 'KeyA')) this.pick(-1);
    if (inp.wasPressed('KeyS')) this.slow = !this.slow;
    if (inp.wasPressed('KeyR')) {
      this.running = !this.running;
      this.diving = false;
    }
    if (inp.wasPressed('KeyV')) {
      this.diving = !this.diving;
      this.running = false;
    }
    if (inp.wasPressed('Digit1')) this.hold = 'prep';
    if (inp.wasPressed('Digit2')) this.hold = 'contact';
    if (inp.wasPressed('Digit3')) this.hold = 'follow';
    if (inp.wasPressed('Digit0', 'Space')) this.hold = null;
    if (inp.wasPressed('Escape')) this.app.go(new TitleScene(this.app));
    this.t = (this.t + dt * (this.slow ? 0.25 : 1)) % LOOP;
  }

  private pick(dir: number): void {
    this.shot = (this.shot + dir + SHOTS.length) % SHOTS.length;
    this.t = 0;
  }

  private animAt(side: 1 | -1): { anim: ShotAnim | null; phase: string } {
    const kind = SHOTS[this.shot];
    const contactY = 0.95;
    if (this.hold === 'prep') return { anim: { kind, side, phase: 'prep', t: PREP, contactY }, phase: 'PREPARATION (telegraph)' };
    if (this.hold === 'contact') return { anim: { kind, side, phase: 'swing', t: SWING_TIMELINE.contact, contactY }, phase: 'CONTACT' };
    if (this.hold === 'follow') return { anim: { kind, side, phase: 'swing', t: SWING_TIMELINE.follow, contactY }, phase: 'FOLLOW-THROUGH' };
    let t = this.t;
    if (t < IDLE) return { anim: null, phase: 'READY' };
    t -= IDLE;
    if (t < PREP) return { anim: { kind, side, phase: 'prep', t, contactY }, phase: 'PREPARATION (telegraph)' };
    t -= PREP;
    if (t < PLAYER.swingVisTime) {
      const phase = t < SWING_TIMELINE.contact ? 'SWING' : t < SWING_TIMELINE.follow ? 'FOLLOW-THROUGH' : 'RECOVER';
      return { anim: { kind, side, phase: 'swing', t, contactY }, phase };
    }
    return { anim: null, phase: 'READY' };
  }

  render(ctx: CanvasRenderingContext2D): void {
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    drawCourt(ctx, this.cam, { tColor: null, time: this.time });

    let phaseLabel = '';
    const order = [...FIGURES].sort((a, b) => a.z - b.z);
    for (const f of order) {
      const { anim, phase } = this.animAt(f.side);
      phaseLabel = phase;
      let x = f.x;
      let z = f.z;
      let facing = 0;
      let speed = 0;
      let vx = 0;
      let vz = 0;
      let runPhase = 0;
      let anim0 = anim;
      let dive: number | null = null;
      if (this.running) {
        // Run a lap so every facing direction shows up.
        const w = 2.4;
        const r = 0.9;
        const a = this.time * w + f.x;
        x = f.x + Math.cos(a) * r;
        z = f.z + Math.sin(a) * r;
        vx = -Math.sin(a) * r * w;
        vz = Math.cos(a) * r * w;
        speed = r * w;
        facing = Math.max(-PLAYER.maxRunTurn, Math.min(PLAYER.maxRunTurn, Math.atan2(vx, -vz)));
        runPhase = (this.time * speed) / (2 * strideFor(speed));
        anim0 = null;
      } else if (this.diving) {
        dive = this.t % (PLAYER.diveTime + 0.4);
        const hitT = 0.25;
        anim0 = dive < hitT ? { kind: 'lob', side: f.side, phase: 'prep', t: dive, contactY: 0.4 } : { kind: 'lob', side: f.side, phase: 'swing', t: dive - hitT, contactY: 0.4 };
        if (dive > PLAYER.diveTime) {
          dive = null;
          anim0 = null;
        }
        facing = f.side > 0 ? 0.6 : -0.6;
      }
      const feet = this.cam.project(x, 0, z);
      ellipse(ctx, feet.x, feet.y, 0.36 * feet.scale, 0.14 * feet.scale, 'rgba(40,25,10,0.28)');
      drawRig(ctx, this.cam, { x, z, facing, speed, vx, vz, runPhase, anim: anim0, dive }, { shirt: PLAYER_COLORS[f.side > 0 ? 0 : 1] });
      const tag = this.cam.project(x, 2.05, z);
      text(ctx, f.side > 0 ? 'forehand' : 'backhand', tag.x, tag.y, { size: 12, color: '#fff', shadow: true, weight: '600' });
    }

    roundRect(ctx, 14, 10, VIEW_W - 28, 52, 10, 'rgba(10,14,26,0.8)');
    text(ctx, 'POSE LAB', 34, 36, { size: 18, align: 'left', color: '#5be49b' });
    text(ctx, this.running ? 'RUN CYCLE' : this.diving ? 'DIVE' : `◀ ${SHOT_LABEL[SHOTS[this.shot]]} ▶`, VIEW_W / 2 - 120, 36, { size: 22 });
    text(ctx, this.running || this.diving ? '' : phaseLabel, VIEW_W / 2 + 170, 36, { size: 14, color: '#ffd23a' });
    text(ctx, `${this.slow ? 'SLOW-MO 0.25×' : 'real time'}${this.hold ? ' · held' : ''}`, VIEW_W - 34, 36, { size: 13, align: 'right', color: '#9aa4bf', weight: '600' });
    text(ctx, '←→ shot  ·  1 prep  2 contact  3 follow  0 loop  ·  S slow-mo  ·  R run cycle  ·  V dive  ·  ESC back', VIEW_W / 2, VIEW_H - 18, { size: 13, color: '#dfe4f2', weight: '600', shadow: true });
  }
}
