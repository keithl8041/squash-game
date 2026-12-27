import type { Match, PointOutcome } from './match';
import type { RallyResult } from './referee';

/**
 * What the marker says once the referee has called a rally: whose serve it is
 * and the score, the server's first ("Hand out, three-four"). Words only, no
 * sound, so it can be checked. Players are "you", or go by their names.
 */

const NUMBERS = ['love', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
export const say = (n: number): string => NUMBERS[n] ?? String(n);

/** "three-four", or "four all". */
export const saidScore = (a: number, b: number): string => (a === b ? `${say(a)} all` : `${say(a)}-${say(b)}`);

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Names are in capitals on screen: said (and spelled) like names. */
function called(name: string): string {
  return name === 'CPU' ? 'the C P U' : name.toLowerCase().replace(/(^|[\s'-])[a-z]/g, (c) => c.toUpperCase());
}

/** Before the first serve of a game. */
export function openingCall(m: Match): string {
  const first = m.gameScores.length === 0;
  return first && m.gamesToWin > 1 ? `Best of ${say(m.gamesToWin * 2 - 1)} games. Love all` : 'Love all';
}

export interface MarkedPoint {
  result: Pick<RallyResult, 'winner' | 'replay'>;
  outcome: PointOutcome;
  /** King of the Court: how many the King has now won in a row. */
  reign?: number;
  /** The server before the rally. */
  served: number;
}

/** After a rally. `m` is the match as it stands now. */
export function markerCall(m: Match, p: MarkedPoint, names: readonly [string, string]): string {
  const { result, outcome } = p;
  const w = result.winner;
  const you = names[w] === 'YOU';
  const who = you ? 'you' : called(names[w]);
  if (m.scoring === 'king') {
    if (result.replay) return 'Play it again';
    if (outcome.handOut) return you ? "You're the new King" : `New King: ${who}`;
    const run = p.reign && p.reign > 1 ? `, ${say(p.reign)} in a row` : '';
    return `${cap(who)} ${you ? 'stay' : 'stays'} on${run}`;
  }
  if (outcome.gameWon) {
    const last = m.gameScores[m.gameScores.length - 1];
    const score = cap(saidScore(last[w], last[1 - w]));
    const [a, b] = [m.games[w], m.games[1 - w]];
    const games = (n: number) => `${say(n)} ${n === 1 ? 'game' : 'games'}`;
    if (outcome.matchWon) return `${score}. Match to ${who}${m.gamesToWin > 1 ? `, ${games(a)} to ${say(b)}` : ''}`;
    if (a === b) return `${score}. Game to ${who}. ${cap(games(a))} all`;
    const l = 1 - w;
    const [front, up, down] = a > b ? [w, a, b] : [l, b, a];
    const leads = names[front] === 'YOU' ? 'You lead' : `${cap(called(names[front]))} leads`;
    return `${score}. Game to ${who}. ${leads}, ${games(up)} to ${say(down)}`;
  }
  const s = m.server;
  const [mine, theirs] = [m.scores[s], m.scores[1 - s]];
  const parts = [saidScore(mine, theirs)];
  if (!result.replay && s !== p.served) parts.unshift('hand out');
  // Extra points: said once, when it first gets there.
  if (!result.replay && m.scoring === 'par' && mine === 10 && theirs === 10) parts.push('a player must win by two');
  if (!result.replay && m.scoring === 'english' && mine === 8 && theirs === 8) parts.push('set two');
  const ball = [0, 1].find((i) => m.gameBall(i));
  if (ball !== undefined) parts.push(m.games[ball] + 1 >= m.gamesToWin ? 'match ball' : 'game ball');
  return cap(parts.join(', '));
}
