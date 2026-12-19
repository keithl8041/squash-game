import type { Camera } from '../engine/camera';
import { ellipse, text } from '../engine/draw';
import type { Rng } from '../engine/math';
import type { BallEvent } from '../game/ball';

interface Mark {
  e: BallEvent;
  age: number;
}

interface FloatText {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  size: number;
  age: number;
  life: number;
}

const MARK_LIFE = 0.9;

/** Purely cosmetic feedback; never feeds back into the simulation. */
export class Effects {
  private marks: Mark[] = [];
  private texts: FloatText[] = [];
  private shakeAmp = 0;

  update(dt: number): void {
    for (const m of this.marks) m.age += dt;
    for (const t of this.texts) t.age += dt;
    this.marks = this.marks.filter((m) => m.age < MARK_LIFE);
    this.texts = this.texts.filter((t) => t.age < t.life);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 30);
  }

  mark(e: BallEvent): void {
    if (e.speed > 0.8) this.marks.push({ e, age: 0 });
  }

  float(x: number, y: number, z: number, str: string, color = '#fff', size = 22, life = 1.1): void {
    this.texts.push({ x, y, z, text: str, color, size, age: 0, life });
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  shakeOffset(rng: Rng): { x: number; y: number } {
    if (this.shakeAmp <= 0) return { x: 0, y: 0 };
    return { x: (rng() - 0.5) * this.shakeAmp, y: (rng() - 0.5) * this.shakeAmp };
  }

  drawMarks(ctx: CanvasRenderingContext2D, cam: Camera): void {
    for (const m of this.marks) {
      const p = cam.project(m.e.x, m.e.y, m.e.z);
      const k = 1 - m.age / MARK_LIFE;
      const r = (0.05 + 0.12 * (1 - k)) * p.scale;
      const flat = m.e.surface === 'floor' ? 0.38 : m.e.surface === 'left' || m.e.surface === 'right' ? 0.6 : 1;
      const rx = m.e.surface === 'left' || m.e.surface === 'right' ? r * 0.45 : r;
      ellipse(ctx, p.x, p.y, rx, r * flat, undefined, `rgba(30,30,30,${0.5 * k})`, 2);
    }
  }

  drawTexts(ctx: CanvasRenderingContext2D, cam: Camera): void {
    for (const t of this.texts) {
      const p = cam.project(t.x, t.y + t.age * 0.6, t.z);
      const k = t.age / t.life;
      text(ctx, t.text, p.x, p.y, { size: t.size, color: t.color, shadow: true, alpha: 1 - k * k });
    }
  }
}
