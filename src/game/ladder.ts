import { BALL_TYPES, type CpuSkill } from './ballTypes';
import type { RallyShot, ServeKind } from './shots';

/** How a CPU likes to play: multipliers on its shot and serve choices. */
export interface CpuStyle {
  shots?: Partial<Record<RallyShot, number>>;
  serves?: Partial<Record<ServeKind, number>>;
}

export interface Rung {
  name: string;
  /** Name on the in-match scoreboard. */
  short: string;
  blurb: string;
  ballIndex: number;
  /** Multipliers on the ball level's CPU skill (e.g. speed 1.08 = quicker about the court). */
  skillMul?: Partial<Record<keyof CpuSkill, number>>;
  style?: CpuStyle;
}

/** The club ladder, bottom rung first. Beat a rung to unlock the next. */
export const LADDER: readonly Rung[] = [
  { name: 'Club Night Newbie', short: 'NEWBIE', blurb: 'Just joined. Hits it back, mostly.', ballIndex: 0, skillMul: { aimError: 1.2, speed: 0.95 } },
  {
    name: 'The Lobber',
    short: 'LOBBER',
    blurb: 'Everything goes up. Be patient on the T.',
    ballIndex: 0,
    skillMul: { reaction: 0.7, aimError: 0.5, speed: 1.1, posError: 0.6 },
    style: { shots: { lob: 3, crossLob: 3, drop: 0.5, crossDrop: 0.5, kill: 0, crossKill: 0 }, serves: { lobServe: 3 } },
  },
  {
    name: 'The Boaster',
    short: 'BOASTER',
    blurb: 'Loves the front corners. Watch for the boast.',
    ballIndex: 1,
    style: { shots: { boast: 3, drop: 1.8, crossDrop: 1.5 }, serves: { cornerServe: 2 } },
  },
  {
    name: 'The Retriever',
    short: 'RETRIEVER',
    blurb: 'Gets everything back. You have to finish the point.',
    ballIndex: 1,
    skillMul: { speed: 1.1, reaction: 0.85, aimError: 1.1 },
    style: { shots: { lob: 1.6, crossLob: 1.6, drop: 0.6, kill: 0.5, crossKill: 0.5 } },
  },
  {
    name: 'The Shot-Maker',
    short: 'SHOT-MAKER',
    blurb: 'Goes short at every chance. Brilliant or in the tin.',
    ballIndex: 2,
    skillMul: { aimError: 1.15, read: 1.2, disguise: 2 },
    style: { shots: { drop: 2.5, crossDrop: 2, boast: 1.5, drive: 0.6, kill: 2, crossKill: 2 }, serves: { hardServe: 2 } },
  },
  {
    name: 'Box League Grinder',
    short: 'GRINDER',
    blurb: 'Length, length, length. Don\'t get stuck at the back.',
    ballIndex: 2,
    skillMul: { aimError: 0.9 },
    style: { shots: { drive: 2, crossDrive: 1.5, drop: 0.5, crossDrop: 0.5, boast: 0.5, kill: 0.5, crossKill: 0.5 } },
  },
  { name: 'Club Captain', short: 'CAPTAIN', blurb: 'Plays the percentages. No free points.', ballIndex: 3 },
  {
    name: 'Club Champion',
    short: 'CHAMPION',
    blurb: 'Top of the ladder. Quick, accurate and reads your swing.',
    ballIndex: 3,
    skillMul: { reaction: 0.9, aimError: 0.9, speed: 1.03, read: 1.15, disguise: 1.3 },
    style: { serves: { hardServe: 1.5, cornerServe: 1.5 } },
  },
];

/** People from the club you can ask for by name in a one-off match. As good as the ball you pick. */
export const GUESTS: readonly Rung[] = [
  { name: 'Alex', short: 'ALEX', blurb: 'Floats the serve in high, then straight to the T.', ballIndex: 0, style: { serves: { lobServe: 4 } } },
];

/** The CPU skill for a rung: its ball level's skill with the rung's tweaks. */
export function rungSkill(r: Rung): CpuSkill {
  const base: CpuSkill = { ...BALL_TYPES[r.ballIndex].cpu };
  for (const [k, m] of Object.entries(r.skillMul ?? {}) as [keyof CpuSkill, number][]) {
    const v = base[k];
    if (v !== undefined) base[k] = k === 'read' || k === 'shotSense' || k === 'disguise' ? Math.min(1, v * m) : v * m;
  }
  return base;
}

/** Ladder progress: how many rungs have been beaten (the next one is unlocked). */
export interface LadderProgress {
  beaten: number;
}

export function isUnlocked(p: LadderProgress, rung: number): boolean {
  return rung <= p.beaten;
}

/** A win on a rung beats it (and unlocks the next); replays of lower rungs change nothing. */
export function recordWin(p: LadderProgress, rung: number): LadderProgress {
  return { beaten: Math.min(LADDER.length, Math.max(p.beaten, rung + 1)) };
}

const KEY = 'backToTheT.ladder';

/** Saved progress; storage can be missing or blocked, so fall back to a fresh ladder. */
export function loadProgress(): LadderProgress {
  try {
    const n = Number(JSON.parse(localStorage.getItem(KEY) ?? '{}').beaten);
    return { beaten: Number.isFinite(n) ? Math.max(0, Math.min(LADDER.length, Math.floor(n))) : 0 };
  } catch {
    return { beaten: 0 };
  }
}

/** Save a win on this rung. True if it unlocked something new. */
export function saveWin(rung: number): boolean {
  const before = loadProgress();
  const after = recordWin(before, rung);
  if (after.beaten === before.beaten) return false;
  saveProgress(after);
  return true;
}

export function saveProgress(p: LadderProgress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Progress just won't persist.
  }
}
