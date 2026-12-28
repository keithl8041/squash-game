import type { Rng } from '../engine/math';
import { LADDER, rungSkill, type Rung } from './ladder';
import type { CpuSkill } from './ballTypes';

/**
 * The box league: the club in three boxes of four. You play everyone in your
 * box once; then whoever won each box goes up one, and whoever came bottom goes
 * down. The members play each other too, with results made up from how good
 * they are. Saved in the browser.
 */

export const YOU = 'YOU';
export const BOXES = 3;
export const BOX_SIZE = 4;
/** What each box plays with, top box first: double yellow, red, blue. */
export const BOX_BALL: readonly number[] = [3, 1, 0];
/** Points for a win; and for losing, if you took a game or got this many in the last one. */
export const WIN_POINTS = 3;
export const CLOSE = 7;

/** Three more members, to make up the numbers with the ladder's eight. */
const JUNIOR: Rung = { name: 'The Junior', short: 'JUNIOR', blurb: 'Runs for everything. Hits it as hard as possible.', ballIndex: 0, skillMul: { speed: 1.12, aimError: 1.3 }, style: { shots: { drive: 1.6, kill: 2, crossKill: 2, lob: 0.3, crossLob: 0.3 }, serves: { hardServe: 3 } } };
const VETERAN: Rung = { name: 'The Veteran', short: 'VETERAN', blurb: "Doesn't run much. Doesn't need to.", ballIndex: 1, skillMul: { speed: 0.95, aimError: 0.75, reaction: 0.78, posError: 0.9 }, style: { shots: { drop: 2, crossDrop: 1.5, lob: 2, crossLob: 1.5 }, serves: { lobServe: 3 } } };
const LEFTY: Rung = { name: 'The Left-Hander', short: 'LEFTY', blurb: 'Your backhand corner is their forehand. All day.', ballIndex: 2, style: { shots: { crossDrive: 2, crossDrop: 1.5 }, serves: { cornerServe: 2 } } };

/** Everyone but you, weakest first. */
export const LEAGUE: readonly Rung[] = [LADDER[0], JUNIOR, LADDER[1], LADDER[2], LADDER[3], VETERAN, LADDER[4], LEFTY, LADDER[5], LADDER[6], LADDER[7]];

export const memberCalled = (id: string): Rung | undefined => LEAGUE.find((m) => m.short === id);

/** A member's skill on their box's ball, with their own ways on top. */
export const boxSkill = (m: Rung, box: number): CpuSkill => rungSkill({ ...m, ballIndex: BOX_BALL[box] });

export interface BoxResult {
  winner: string;
  loser: string;
  /** Points won by, a game. */
  margin: number;
  /** The loser made a match of it: a point for them. */
  close: boolean;
}

export interface BoxLeague {
  round: number;
  /** Who's in each box, top box first. */
  boxes: string[][];
  /** Your box's results this round. */
  results: BoxResult[];
  /** How you got on last round. Boxes and places count from 0. */
  last?: RoundEnd;
}

export interface RoundEnd {
  place: number;
  from: number;
  to: number;
}

export interface BoxRow {
  id: string;
  played: number;
  won: number;
  points: number;
  difference: number;
}

/** You start at the bottom, like anyone who's just joined. */
export function newLeague(): BoxLeague {
  const ids = [YOU, ...LEAGUE.map((m) => m.short)].reverse();
  return { round: 1, boxes: Array.from({ length: BOXES }, (_, b) => ids.slice(b * BOX_SIZE, (b + 1) * BOX_SIZE)), results: [] };
}

export const yourBox = (l: BoxLeague): number => l.boxes.findIndex((b) => b.includes(YOU));

/** Who you've still to play this round. There's always someone: the last match starts a new round. */
export function toPlay(l: BoxLeague): string[] {
  const met = l.results.filter((r) => r.winner === YOU || r.loser === YOU).flatMap((r) => [r.winner, r.loser]);
  return l.boxes[yourBox(l)].filter((id) => id !== YOU && !met.includes(id));
}

/** Your next opponent: the one you picked, if you've still to play them. */
export function opponentIn(l: BoxLeague, picked?: string): string {
  const left = toPlay(l);
  return picked !== undefined && left.includes(picked) ? picked : left[0];
}

/** The table: points, then points difference; still level, whoever started the round higher. */
export function table(box: readonly string[], results: readonly BoxResult[]): BoxRow[] {
  const rows = box.map((id) => ({ id, played: 0, won: 0, points: 0, difference: 0 }));
  const row = (id: string) => rows.find((r) => r.id === id)!;
  for (const r of results) {
    const [w, l] = [row(r.winner), row(r.loser)];
    w.played++;
    l.played++;
    w.won++;
    w.points += WIN_POINTS;
    if (r.close) l.points++;
    w.difference += r.margin;
    l.difference -= r.margin;
  }
  return rows.sort((a, b) => b.points - a.points || b.difference - a.difference);
}

/** Two members play: the better one usually wins, and by more. */
function played(a: string, b: string, rng: Rng): BoxResult {
  const place = (id: string) => LEAGUE.findIndex((m) => m.short === id);
  const gap = place(a) - place(b);
  const aWins = rng() < 1 / (1 + Math.exp(-0.35 * gap));
  const margin = 2 + Math.floor(rng() * 7);
  return { winner: aWins ? a : b, loser: aWins ? b : a, margin, close: 11 - margin >= CLOSE };
}

function roundRobin(box: readonly string[], rng: Rng): BoxResult[] {
  return box.flatMap((a, i) => box.slice(i + 1).map((b) => played(a, b, rng)));
}

/** You've played `opponent`. The other two in your box play as well, and after your last match everyone moves. */
export function record(l: BoxLeague, opponent: string, won: boolean, margin: number, close: boolean, rng: Rng): { league: BoxLeague; ended: RoundEnd | null } {
  if (!toPlay(l).includes(opponent)) return { league: l, ended: null };
  const from = yourBox(l);
  const results = [...l.results, { winner: won ? YOU : opponent, loser: won ? opponent : YOU, margin, close }];
  // Round by round: whoever hasn't got a match against you has one against each other.
  const [a, b] = l.boxes[from].filter((id) => id !== YOU && id !== opponent);
  results.push(played(a, b, rng));
  const league = { ...l, results };
  if (results.filter((r) => r.winner === YOU || r.loser === YOU).length < BOX_SIZE - 1) return { league, ended: null };

  const orders = l.boxes.map((box, i) => table(box, i === from ? results : roundRobin(box, rng)).map((r) => r.id));
  const place = orders[from].indexOf(YOU);
  const boxes = orders.map((order, i) => [
    ...(i > 0 ? [orders[i - 1][BOX_SIZE - 1]] : [order[0]]),
    ...order.slice(1, -1),
    ...(i < BOXES - 1 ? [orders[i + 1][0]] : [order[BOX_SIZE - 1]]),
  ]);
  const ended = { place, from, to: boxes.findIndex((box) => box.includes(YOU)) };
  return { league: { round: l.round + 1, boxes, results: [], last: ended }, ended };
}

const KEY = 'backToTheT.boxLeague';

/** The saved league, or a new one if there isn't one that makes sense. */
export function loadLeague(): BoxLeague {
  const fresh = newLeague();
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? 'null') as BoxLeague | null;
    if (!l) return fresh;
    const everyone = fresh.boxes.flat().sort().join();
    const whole = (n: unknown) => typeof n === 'number' && Number.isInteger(n);
    if (!whole(l.round) || l.boxes.length !== BOXES || l.boxes.some((b) => b.length !== BOX_SIZE) || l.boxes.flat().sort().join() !== everyone) return fresh;
    const mine = l.boxes[yourBox(l)];
    const sound = (r: BoxResult) => mine.includes(r.winner) && mine.includes(r.loser) && whole(r.margin) && typeof r.close === 'boolean';
    if (!Array.isArray(l.results) || !l.results.every(sound) || !toPlay(l).length) return { ...fresh, round: l.round, boxes: l.boxes };
    const last = l.last && [l.last.place, l.last.from, l.last.to].every(whole) ? l.last : undefined;
    return { round: l.round, boxes: l.boxes, results: l.results, last };
  } catch {
    return fresh;
  }
}

function saveLeague(l: BoxLeague): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    // It just won't be remembered.
  }
}

/** Saves your match (each game's points, yours first) and says how that leaves you. */
export function saveBoxMatch(opponent: string, won: boolean, games: readonly (readonly [number, number])[], rng: Rng = Math.random): string {
  const lead = games.reduce((sum, [you, them]) => sum + (won ? you - them : them - you), 0);
  const loser = won ? 1 : 0;
  const close = games.some((g) => g[loser] > g[1 - loser]) || (games.at(-1)?.[loser] ?? 0) >= CLOSE;
  const { league, ended } = record(loadLeague(), opponent, won, Math.max(1, Math.round(lead / Math.max(1, games.length))), close, rng);
  saveLeague(league);
  return ended ? roundNews(ended) : standing(league);
}

export const ordinal = (place: number): string => ['1st', '2nd', '3rd', '4th'][place];

function standing(l: BoxLeague): string {
  const box = yourBox(l);
  const rows = table(l.boxes[box], l.results);
  const place = rows.findIndex((r) => r.id === YOU);
  return `Box ${box + 1}: you're ${ordinal(place)} with ${rows[place].points} point${rows[place].points === 1 ? '' : 's'}, and ${toPlay(l).length} to play.`;
}

export function roundNews({ place, from, to }: RoundEnd): string {
  if (to < from) return `You won Box ${from + 1}: up to Box ${to + 1}!`;
  if (to > from) return `Bottom of Box ${from + 1}: down to Box ${to + 1}.`;
  if (place === 0) return 'You won Box 1, the top of the league!';
  return `You came ${ordinal(place)} in Box ${from + 1}, and stay there.`;
}
