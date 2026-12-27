/**
 * The court lights run on a coin meter. Whoever was on before left a bit on
 * it; when that's gone the lights go out, and it takes a coin to bring them
 * back. Only looks and sounds hang on this, never the rally.
 */

/** Left on it by the last booking, and what a coin buys (s). */
export const LEFT_ON_IT = 120;
export const COIN = 240;
const MOST = 2 * COIN;
/** They start to fade with this long to go. */
export const LOW = 20;
/** How dark it is: at the very end of the meter, and once they're out. You can still see to play. */
const FADED = 0.2;
const OUT = 0.58;
/** Going out, and warming up again (s). */
const GO_OUT = 0.35;
const WARM = 1.1;

export type MeterEvent = 'low' | 'out' | null;

export class LightMeter {
  left = LEFT_ON_IT;
  coins = 0;
  /** 0 = lights full on. */
  dark = 0;

  get out(): boolean {
    return this.left <= 0;
  }

  /** `running`: the clock's ticking (it stops once the match is over). Returns what's just happened. */
  step(dt: number, running: boolean): MeterEvent {
    const was = this.left;
    if (running) this.left = Math.max(0, this.left - dt);
    // Slow fades only: nothing here flashes.
    const want = this.out ? OUT : FADED * Math.max(0, 1 - this.left / LOW);
    const rate = OUT / (want > this.dark ? GO_OUT : WARM);
    this.dark += Math.max(-rate * dt, Math.min(rate * dt, want - this.dark));
    if (was > 0 && this.out) return 'out';
    return was > LOW && this.left <= LOW ? 'low' : null;
  }

  /** Room for another? */
  get takes(): boolean {
    return this.left + COIN <= MOST;
  }

  feed(): boolean {
    if (!this.takes) return false;
    this.left += COIN;
    this.coins++;
    return true;
  }
}
