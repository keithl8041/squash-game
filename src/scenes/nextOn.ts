import type { MatchSim } from '../game/sim';
import type { Clubhouse } from '../render/clubhouse';
import type { Effects } from '../render/effects';
import type { App } from './scene';

/** They stand up this long into your booking (s). */
export const GET_UP = 150;
/** Then the first knock, once a rally's over, and this long between knocks. */
export const FIRST_KNOCK = 180;
export const KNOCK_AGAIN = 45;
/** Not on top of the referee's call (s). */
const AFTER_POINT = 1.4;
const SAID_FOR = 2.6;

/** More pointed each time, then they give up and just stand there. */
export const LINES = ["We've got it next!", 'Last couple of points?', "That's your time!", 'We did book, you know', 'Unbelievable'] as const;
export const AGAIN = 'Another one?!';
export const AT_LAST = 'Good game! Our court';

/** Your time's nearly up, and the next booking would like their court. They only ever knock between points. */
export class NextOn {
  private t = 0;
  private knocks = 0;
  private due = FIRST_KNOCK;
  private overFor = 0;

  /** `rematch`: they've been waiting since the last match. */
  constructor(private app: App, private sim: MatchSim, private club: Clubhouse, private effects: Effects, private rematch: boolean) {
    if (!rematch) return;
    club.booking.getUp(true);
    this.t = this.due = 0;
  }

  update(dt: number): void {
    const { sim, club } = this;
    const { booking } = club;
    this.t += dt;
    if (sim.matchOver) {
      const was = this.overFor;
      this.overFor += dt;
      if (booking.there && was < AFTER_POINT && this.overFor >= AFTER_POINT) this.say(AT_LAST, 1);
      return;
    }
    if (this.t >= GET_UP) booking.getUp();
    if (this.t < this.due || this.knocks >= LINES.length || !booking.there || sim.state !== 'point' || sim.sincePoint < AFTER_POINT) return;
    this.due = this.t + KNOCK_AGAIN;
    booking.knock();
    this.app.sound.play('knock_glass', { vol: 0.55, pan: 0.6, depth: 0.4 });
    this.say(this.rematch && this.knocks === 0 ? AGAIN : LINES[this.knocks], 0);
    this.knocks++;
  }

  private say(line: string, who: 0 | 1): void {
    const p = this.club.booking.people[who];
    this.effects.float(p.x + 0.5, 2.15, p.z, `"${line}"`, '#ffe9b0', 19, SAID_FOR);
  }
}
