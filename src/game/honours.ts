import { LADDER, loadProgress } from './ladder';
import type { SimEvent } from './sim';

/**
 * The honours board by the bar. Club members hold every line of it to begin
 * with; do better and your name goes up instead. Saved in the browser.
 */

export type HonourId = 'champion' | 'rally' | 'winners' | 'streak' | 'reign';

export interface Honour {
  id: HonourId;
  title: string;
  /** What to do to get on it, shown under the board. */
  how: string;
  /** Who's up there until you are (a place on the ladder), and what you have to beat. */
  holder: number;
  mark: number;
  /** The figure as it's painted. */
  figure: (n: number) => string;
}

const shots = (n: number) => `${n} shots`;
const row = (n: number) => `${n} in a row`;

export const HONOURS: readonly Honour[] = [
  { id: 'champion', title: 'Club champion', how: 'Beat everyone on the club ladder.', holder: 7, mark: 0, figure: () => '' },
  { id: 'rally', title: 'Longest rally', how: 'Any rally in a match against one opponent, win or lose.', holder: 3, mark: 14, figure: shots },
  { id: 'winners', title: 'Most winners in a game', how: 'Shots your opponent never got back.', holder: 4, mark: 10, figure: (n) => `${n} winners` },
  { id: 'streak', title: 'Matches won in a row', how: 'Against the club or online. A defeat starts it again.', holder: 5, mark: 5, figure: row },
  { id: 'reign', title: 'Longest reign as King', how: 'Rallies won in a row as King of the Court.', holder: 6, mark: 4, figure: row },
];

/** What's been saved: your lines (figure and day), and the run you're on. */
export interface HonoursSaved {
  lines: Partial<Record<HonourId, { n: number; on: string }>>;
  run: number;
}

export interface BoardLine {
  honour: Honour;
  name: string;
  yours: boolean;
  figure: string;
  /** Month and year, for your own. */
  when: string;
}

const KEY = 'backToTheT.honours';

export function loadHonours(): HonoursSaved {
  const out: HonoursSaved = { lines: {}, run: 0 };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { lines?: Record<string, { n?: unknown; on?: unknown }>; run?: unknown };
    const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
    if (whole(s.run)) out.run = s.run;
    for (const h of HONOURS) {
      const l = s.lines?.[h.id];
      if (l && whole(l.n) && l.n > h.mark && typeof l.on === 'string') out.lines[h.id] = { n: l.n, on: l.on };
    }
  } catch {
    // A fresh board.
  }
  return out;
}

function save(s: HonoursSaved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // It just won't be remembered.
  }
}

/** Puts a figure on the board if it's the best yet. True if it is. */
export function claim(s: HonoursSaved, id: HonourId, n: number, on: string): boolean {
  const { mark } = HONOURS.find((h) => h.id === id)!;
  if (n <= Math.max(mark, s.lines[id]?.n ?? 0)) return false;
  s.lines[id] = { n, on };
  return true;
}

/** "2026-12-27" → "Dec 2026". */
function monthOf(on: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(on);
  const name = m && ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return name ? `${name} ${m[1]}` : '';
}

/** The board as it's painted now. */
export function board(s = loadHonours()): BoardLine[] {
  // Anyone who'd already got to the top of the ladder is champion.
  const champion = loadProgress().beaten >= LADDER.length;
  return HONOURS.map((honour) => {
    const mine = s.lines[honour.id];
    const yours = mine !== undefined || (honour.id === 'champion' && champion);
    return { honour, yours, name: yours ? 'You' : LADDER[honour.holder].name, figure: honour.figure(mine?.n ?? honour.mark), when: mine ? monthOf(mine.on) : '' };
  });
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Watches a match of yours, and paints up anything worth it, there and then. */
export class HonoursWatch {
  /** New on the board this match. */
  readonly fresh = new Set<HonourId>();
  private shots = 0;
  private winners = 0;

  /** `you`: your seat. `ladder`: the rung you're playing, if it's a ladder match. */
  constructor(private you: number, private ladder: number | null = null) {}

  /** Returns what's just gone up. */
  onEvent(ev: SimEvent): HonourId[] {
    if (ev.type === 'serveReady') this.shots = 0;
    if (ev.type === 'strike') this.shots++;
    if (ev.type !== 'rallyEnd') return [];
    const { result, outcome } = ev;
    const tries: [HonourId, number][] = [];
    if (!result.replay) {
      tries.push(['rally', this.shots]);
      if (result.winner === this.you && (result.call === 'NOT UP' || result.call === 'NICK')) tries.push(['winners', ++this.winners]);
    }
    this.shots = 0;
    if (outcome.gameWon) this.winners = 0;
    const s = loadHonours();
    if (outcome.matchWon) {
      const won = result.winner === this.you;
      s.run = won ? s.run + 1 : 0;
      tries.push(['streak', s.run]);
      if (won && this.ladder === LADDER.length - 1 && !s.lines.champion) tries.push(['champion', 1]);
    }
    return this.put(s, tries, outcome.matchWon);
  }

  /** King of the Court: rallies you've won in a row. */
  reign(n: number): HonourId[] {
    return this.put(loadHonours(), [['reign', n]], false);
  }

  private put(s: HonoursSaved, tries: [HonourId, number][], always: boolean): HonourId[] {
    const got = tries.filter(([id, n]) => claim(s, id, n, today())).map(([id]) => id);
    if (got.length || always) save(s);
    const news = got.filter((id) => !this.fresh.has(id));
    for (const id of got) this.fresh.add(id);
    return news;
  }
}
