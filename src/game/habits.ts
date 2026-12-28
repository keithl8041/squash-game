import type { Player } from './player';
import { mix, type ActKind } from './reactions';

/**
 * The little things people do before a serve. Everyone has their favourites,
 * and a usual number of bounces, so you come to recognise them. They fill the
 * waiting that's already there and give way to any key, so no serve comes
 * sooner or later for them.
 */
export interface Habits {
  /** Usual bounces of the ball before serving. */
  bounces: number;
  /** With the ball in the hand, before bouncing it. */
  serving: readonly ActKind[];
  /** Waiting to receive. */
  receiving: readonly ActKind[];
}

/** Every act that's only a habit: a key, or the throw, ends it. */
const ALL: ReadonlySet<ActKind> = new Set<ActKind>(['glance', 'glanceR', 'check', 'tapShoe', 'loosen', 'toes', 'twirl', 'tug', 'brow', 'lace']);

/** Ladder players, by their short name. */
const CAST: Readonly<Record<string, Habits>> = {
  NEWBIE: { bounces: 3, serving: ['check', 'glance'], receiving: ['tug', 'brow'] },
  LOBBER: { bounces: 1, serving: ['glance', 'loosen'], receiving: ['twirl', 'tug'] },
  BOASTER: { bounces: 2, serving: ['loosen', 'tapShoe'], receiving: ['twirl', 'toes'] },
  RETRIEVER: { bounces: 2, serving: ['tapShoe', 'glance'], receiving: ['toes', 'brow'] },
  'SHOT-MAKER': { bounces: 1, serving: ['check', 'loosen'], receiving: ['twirl', 'tug'] },
  GRINDER: { bounces: 3, serving: ['tapShoe', 'check'], receiving: ['brow', 'tug'] },
  CAPTAIN: { bounces: 2, serving: ['glance', 'check'], receiving: ['tug', 'twirl'] },
  JUNIOR: { bounces: 3, serving: ['tapShoe', 'loosen'], receiving: ['toes', 'twirl'] },
  VETERAN: { bounces: 1, serving: ['loosen', 'check'], receiving: ['brow', 'tug'] },
  LEFTY: { bounces: 2, serving: ['check', 'glance'], receiving: ['twirl', 'toes'] },
  ALEX: { bounces: 3, serving: ['glance', 'check'], receiving: ['toes', 'twirl'] },
  CHAMPION: { bounces: 2, serving: ['glance', 'loosen'], receiving: ['toes', 'twirl'] },
};

/** Everyone else, by place on court or which club member they are. */
export const MANNERS: readonly Habits[] = [
  { bounces: 2, serving: ['check', 'glance'], receiving: ['toes', 'twirl'] },
  { bounces: 2, serving: ['tapShoe', 'loosen'], receiving: ['toes', 'tug'] },
  { bounces: 1, serving: ['glance', 'check'], receiving: ['twirl', 'brow'] },
  { bounces: 3, serving: ['loosen', 'tapShoe'], receiving: ['brow', 'toes'] },
  { bounces: 1, serving: ['check', 'loosen'], receiving: ['tug', 'twirl'] },
  { bounces: 3, serving: ['glance', 'tapShoe'], receiving: ['tug', 'brow'] },
  { bounces: 2, serving: ['loosen', 'check'], receiving: ['twirl', 'toes'] },
  { bounces: 2, serving: ['tapShoe', 'glance'], receiving: ['brow', 'tug'] },
];

export function habitsOf(p: Pick<Player, 'name' | 'who' | 'manner'>): Habits {
  return Object.hasOwn(CAST, p.name) ? CAST[p.name] : MANNERS[(p.manner ?? p.who) % MANNERS.length];
}

/** What the server does with the ball in their hand, if anything. `again`: they've bounced it for a while and caught it. `right`: the receiver is over to their right. */
export function serverHabit(p: Player, holds: number, again: boolean, right: boolean): ActKind | null {
  const { serving } = habitsOf(p);
  if (!again && mix(p.who, holds, 1) > 0.55) return null;
  const act = serving[Math.floor(mix(p.who, holds, 2) * serving.length)];
  return act === 'glance' && right ? 'glanceR' : act;
}

/** The receiver's first is this soon (s), then they come round this often. */
const FIRST = 0.45;
const EVERY = 3.2;
/** How likely each time; the shoelace is the rare one. */
const LIKELY = 0.6;
const LACE = 0.03;

/** Which moment for a habit the receiver has got to (-1 = none yet). */
export const habitBeat = (waited: number) => Math.floor((waited - FIRST) / EVERY);

export function receiverHabit(p: Player, holds: number, beat: number): ActKind | null {
  const { receiving } = habitsOf(p);
  const roll = mix(p.who, holds, beat, 3);
  if (roll < LACE) return 'lace';
  return roll < LIKELY ? receiving[Math.floor(mix(p.who, holds, beat, 4) * receiving.length)] : null;
}

/** Stop fidgeting. */
export function endHabit(p: Player): void {
  if (p.act && ALL.has(p.act.kind)) p.endAct();
}

/** How many times a CPU bounces it this time: their usual, give or take one. `roll` 0..1. */
export function bouncesFor(p: Player, roll: number): number {
  return Math.max(1, habitsOf(p).bounces + (roll < 0.15 ? -1 : roll > 0.85 ? 1 : 0));
}

/** Kept waiting, they catch it after this many and start again. */
export const enoughBounces = (p: Player, holds: number) => habitsOf(p).bounces + 2 + (mix(p.who, holds, 5) < 0.5 ? 1 : 0);
