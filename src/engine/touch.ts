import { clamp } from './math';

/**
 * On-screen controls for playing with two thumbs. The stick appears wherever
 * the left thumb lands, and its base trails along if the thumb slides too far,
 * so turning round is instant. The buttons on the right creep toward where the
 * right thumb actually taps, so you never have to look for them. Coordinates
 * are the game's own (1280×720), running past the edges into any side bars.
 */

export type TouchButton = 'hard' | 'soft' | 'dive';

/** Thumb travel for full speed. */
export const STICK_R = 72;
const DEADZONE = 0.14;
/** Each button, from the middle of the cluster. */
export const BUTTONS: Record<TouchButton, { dx: number; dy: number; r: number }> = {
  hard: { dx: -72, dy: 40, r: 74 },
  soft: { dx: 72, dy: -44, r: 74 },
  dive: { dx: -92, dy: -108, r: 42 },
};
/** How far the cluster moves toward each tap. */
const CREEP = 0.3;
/** A tap further out than this (in button radii) brings the button right to the thumb. */
const FAR = 1.7;

export class TouchControls {
  stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  /** Fingers on buttons. */
  readonly held = new Map<number, TouchButton>();
  /** Middle of the button cluster. */
  at = { x: 1140, y: 560 };
  private area = { left: 0, right: 1280, bottom: 720 };

  /** The visible area, in game coordinates. */
  layout(left: number, right: number, bottom: number): void {
    this.area = { left, right, bottom };
    this.at = this.keepIn({ x: right - 170, y: bottom - 150 });
  }

  down(id: number, x: number, y: number): void {
    const { left, right } = this.area;
    if (x < (left + right) / 2) {
      this.stick ??= { id, ox: x, oy: y, x, y };
      return;
    }
    const button = this.pick(x, y);
    this.held.set(id, button);
    const b = BUTTONS[button];
    const off = { x: x - (this.at.x + b.dx), y: y - (this.at.y + b.dy) };
    const k = Math.hypot(off.x, off.y) > b.r * FAR ? 1 : CREEP;
    if (button !== 'dive') this.at = this.keepIn({ x: this.at.x + off.x * k, y: this.at.y + off.y * k });
  }

  move(id: number, x: number, y: number): void {
    const s = this.stick;
    if (s?.id !== id) return;
    s.x = x;
    s.y = y;
    const d = Math.hypot(x - s.ox, y - s.oy);
    if (d > STICK_R) {
      s.ox += ((x - s.ox) * (d - STICK_R)) / d;
      s.oy += ((y - s.oy) * (d - STICK_R)) / d;
    }
  }

  up(id: number): void {
    if (this.stick?.id === id) this.stick = null;
    this.held.delete(id);
  }

  /** Lets go of everything (paused, or the page lost the touches). */
  reset(): void {
    this.stick = null;
    this.held.clear();
  }

  isHeld(b: TouchButton): boolean {
    for (const h of this.held.values()) if (h === b) return true;
    return false;
  }

  /** Where the stick is pushed (x right, y toward the back), up to length 1. */
  vector(): { x: number; y: number } | null {
    const s = this.stick;
    if (!s) return null;
    const dx = (s.x - s.ox) / STICK_R;
    const dy = (s.y - s.oy) / STICK_R;
    const m = Math.hypot(dx, dy);
    if (m <= DEADZONE) return { x: 0, y: 0 };
    const k = Math.min(1, (m - DEADZONE) / (0.8 - DEADZONE)) / m;
    return { x: dx * k, y: dy * k };
  }

  /** Dive only when it's really hit; otherwise whichever of the two shots is nearer. */
  private pick(x: number, y: number): TouchButton {
    const d = (b: TouchButton) => Math.hypot(x - this.at.x - BUTTONS[b].dx, y - this.at.y - BUTTONS[b].dy);
    if (d('dive') <= BUTTONS.dive.r) return 'dive';
    return d('hard') <= d('soft') ? 'hard' : 'soft';
  }

  private keepIn(p: { x: number; y: number }): { x: number; y: number } {
    const { left, right, bottom } = this.area;
    const mid = (left + right) / 2;
    return { x: clamp(p.x, mid + 190, right - 165), y: clamp(p.y, 330, bottom - 130) };
  }
}
