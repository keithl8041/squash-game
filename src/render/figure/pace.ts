/** Frames looked at together, and how many to let go by after a change. */
const WINDOW = 90;
const SETTLE = 30;
/** A frame that took longer than this (s) was slow, and too many of them is struggling. */
const TOO_SLOW = 1 / 46;
const TOO_MANY = 0.35;

/**
 * Steps the graphics down while a device can't keep up. If a step doesn't make
 * it any quicker, something else is slowing it down: that step is undone, and
 * it stops trying.
 */
export class Pace {
  private n = 0;
  private slow = 0;
  private sum = 0;
  private settle = 0;
  /** How long a frame took before the last step down (s). */
  private before: number | null = null;
  private done = false;

  constructor(public level = 0, private readonly last = 3) {}

  /** A frame took `dt` seconds. True if the level's changed. */
  add(dt: number): boolean {
    // A stall (another tab, a phone call) says nothing about the drawing.
    if (this.done || dt > 0.25) return false;
    if (this.settle > 0) return this.settle--, false;
    this.n++;
    this.sum += dt;
    if (dt > TOO_SLOW) this.slow++;
    if (this.n < WINDOW) return false;
    const mean = this.sum / this.n;
    const struggling = this.slow > this.n * TOO_MANY;
    const { before } = this;
    this.n = this.slow = this.sum = 0;
    this.before = null;
    if (before !== null && struggling && mean > before * 0.95) {
      this.done = true;
      this.level--;
      return true;
    }
    if (!struggling || this.level >= this.last) return false;
    this.before = mean;
    this.settle = SETTLE;
    this.level++;
    return true;
  }
}
