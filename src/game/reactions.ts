import type { Call } from './referee';

/** What a player's body is doing besides running and hitting: a reaction, or handling the ball. */
export type ActKind =
  | 'fist' | 'bigFist' | 'headDown' | 'strings' | 'applaud' | 'argue' | 'shrug' | 'slump' | 'armsUp' | 'despair' | 'shake'
  // The racquet into the other hand, to shake with the right; and back.
  | 'swap'
  | 'scoop' | 'throw' | 'catch' | 'bounce' | 'none'
  // Waiting for a turn.
  | 'stretch' | 'lunge'
  // Habits before a serve (`habits.ts`): the server's, then the receiver's.
  | 'glance' | 'glanceR' | 'check' | 'tapShoe' | 'loosen'
  // A break between games.
  | 'drink' | 'towel'
  // Spinning a racquet for the serve.
  | 'spinRacquet'
  | 'toes' | 'twirl' | 'tug' | 'brow' | 'lace';

export interface Act {
  kind: ActKind;
  /** Seconds in. */
  t: number;
  /** What it took over from, fading out underneath. */
  prev: { kind: ActKind; t: number } | null;
}

/** How long each lasts (s). `bounce` goes on until something else takes over. */
export const ACT_TIME: Readonly<Record<ActKind, number>> = {
  fist: 0.9, bigFist: 1.3, headDown: 1.2, strings: 1.3, applaud: 1.2, argue: 1.3, shrug: 0.9, slump: 1.5, armsUp: 1.9, despair: 1.9, shake: 0.9, swap: 0.6,
  scoop: 0.45, throw: 0.4, catch: 0.4, bounce: 1e9, none: 0.2,
  stretch: 2.6, lunge: 2.8,
  glance: 0.9, glanceR: 0.9, check: 0.95, tapShoe: 0.9, loosen: 0.9,
  drink: 2.6, towel: 2.6,
  spinRacquet: 3,
  toes: 1.5, twirl: 1.1, tug: 1, brow: 1.1, lace: 2.1,
};

/** This far into a `swap`, both hands are on the grip and the racquet changes over (s). */
export const SWAP_AT = 0.25;

/** The big ones are done standing still, turned to the referee and the crowd behind the glass, for this long (s). */
export const ACT_STAND: Readonly<Partial<Record<ActKind, number>>> = { bigFist: 0.8, slump: 0.7, argue: 0.8, armsUp: 1.3, despair: 1.3 };

/** A rally this long means something, whoever wins it. */
export const LONG_RALLY = 10;

export interface PointEnd {
  call: Call;
  winner: number;
  loser: number;
  gameWon: boolean;
  matchWon: boolean;
  /** Shots in the rally, the serve included. */
  shots: number;
  /** The loser was a point from winning the game. */
  saved: boolean;
}

const ERRORS: ReadonlySet<Call> = new Set(['TIN', 'OUT', 'DOWN', 'FAULT', 'FOOT FAULT', 'TOO SLOW']);

/** A number in 0..1 from some integers: variety that's the same on both sides of an online match. */
export function mix(...ns: number[]): number {
  let h = 2166136261;
  for (const n of ns) {
    h = Math.imul(h ^ (n + 1), 16777619);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** How each player takes the end of a point. Mostly small, often nothing; `rolls` (0..1, one each) vary it. */
export function reactions(e: PointEnd, rolls: readonly [number, number]): [ActKind | null, ActKind | null] {
  const out: [ActKind | null, ActKind | null] = [null, null];
  const [w, l] = [e.winner, e.loser];
  const set = (win: ActKind | null, lose: ActKind | null) => {
    out[w] = win;
    out[l] = lose;
    return out;
  };
  if (e.matchWon) return set('armsUp', 'despair');
  if (e.call === 'LET') {
    // Nobody lost it, but the player who was held up (down as the winner) may have fancied a stroke.
    return set(rolls[w] < 0.5 ? 'shrug' : null, null);
  }
  const wronged = e.call === 'STROKE' || e.call === 'NO LET';
  if (e.gameWon) return set('bigFist', wronged ? 'argue' : 'slump');
  if (wronged) return set(null, 'argue');
  const error = ERRORS.has(e.call);
  if (e.shots >= LONG_RALLY || e.call === 'NICK' || e.saved) {
    return set('fist', error ? 'strings' : (e.call === 'NICK' || e.shots >= LONG_RALLY) && rolls[l] < 0.5 ? 'applaud' : 'headDown');
  }
  if (error) return set(rolls[w] < 0.1 ? 'fist' : null, 'strings');
  return set(rolls[w] < 0.25 ? 'fist' : null, rolls[l] < 0.25 ? 'headDown' : null);
}
