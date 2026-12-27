import { KING_PEOPLE } from '../game/king';

/** What's known of one court: how many people are on it, and when it last said so (ms). */
export interface CourtEntry {
  people: number;
  at: number;
  /** Newcomers sent there who haven't shown up in its count yet: when each was sent (ms). */
  sent: number[];
}

/** Someone sent to a court has this long to turn up before their place is offered again (ms). */
const HOLD_MS = 10_000;
/** A court says how many it has at least this often while anyone's there; one that hasn't is taken to be empty (ms). */
export const COURT_REPORT_MS = 2 * 60_000;
const STALE_MS = COURT_REPORT_MS * 2.5;

/**
 * Which King of the Court court a newcomer goes to: the busiest with room, so
 * people meet, and a new one when they're all full. Each court is separate, so
 * there can be as many as it takes; this only hears of comings and goings.
 */
export class Courts {
  constructor(
    private now: () => number = Date.now,
    private courts = new Map<number, CourtEntry>(),
  ) {}

  get entries(): [number, CourtEntry][] {
    return [...this.courts];
  }

  /** `not`: a court that has just turned them away. */
  assign(not: number | null = null): number {
    this.tidy();
    if (not !== null) {
      // It's fuller than we thought.
      const c = this.courts.get(not);
      if (c) c.people = KING_PEOPLE;
    }
    let pick: number | null = null;
    let most = -1;
    for (const [n, c] of [...this.courts].sort((a, b) => a[0] - b[0])) {
      const busy = c.people + c.sent.length;
      if (n !== not && busy < KING_PEOPLE && busy > most) [pick, most] = [n, busy];
    }
    if (pick === null) {
      pick = 1;
      while (this.courts.has(pick) || pick === not) pick++;
      this.courts.set(pick, { people: 0, at: this.now(), sent: [] });
    }
    this.courts.get(pick)!.sent.push(this.now());
    return pick;
  }

  report(court: number, people: number): void {
    const c = this.courts.get(court) ?? { people: 0, at: 0, sent: [] };
    // Whoever's turned up is counted now, not held for.
    c.sent.splice(0, Math.max(0, people - c.people));
    c.people = people;
    c.at = this.now();
    if (people > 0 || c.sent.length) this.courts.set(court, c);
    else this.courts.delete(court);
  }

  private tidy(): void {
    const now = this.now();
    for (const [n, c] of this.courts) {
      c.sent = c.sent.filter((t) => now - t < HOLD_MS);
      if (now - c.at > STALE_MS) c.people = 0;
      if (c.people === 0 && c.sent.length === 0) this.courts.delete(n);
    }
  }
}
