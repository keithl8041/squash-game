import { clamp } from '../engine/math';
import { GRAVITY, type Ball, type BallEvent } from './ball';
import { NO_INTENT, type PlayerIntent } from './controls';
import { COURT } from './court';
import { PLAYER, type Player } from './player';
import { ACT_STAND, ACT_TIME, type ActKind } from './reactions';
import { solveShot } from './shots';

/**
 * Between points: whoever gets to the ball first picks it up and carries or
 * throws it to the player who needs it, while both walk to their marks. Once
 * the match is won they celebrate, meet and shake hands; then the loser knocks
 * the ball about in front of the T while the winner celebrates. The sim runs this
 * for every kind of player, so nothing has to jump. The state is plain data
 * (it goes in snapshots).
 */

export type V3 = [number, number, number];
export interface Spot { x: number; z: number }

export interface Between {
  /** Seconds since the point ended. */
  t: number;
  /** The ball: loose on court, in someone's hand, in the air between them, or being knocked about after the match. */
  phase: 'loose' | 'carry' | 'throw' | 'knock';
  /** Who's fetching it (-1 = not decided yet), then who has it. */
  holder: number;
  /** Who it has to end up with: once the match is over, that's still the winner. */
  to: number;
  /** Where the fetcher will meet it, and when to look again. */
  meet: Spot | null;
  replan: number;
  /** The ball on its way into a hand, or through the air: where from, how far along (s) and how long it takes. In a knock: where the next hit is, and when. */
  from: V3;
  u: number;
  dur: number;
  /** Match over: where they shake hands, and for how long they have been. */
  mid: Spot | null;
  shook: number;
  /** Shots hit in the knock afterwards. */
  hits: number;
  /** Everyone's in place and the ball's in the right hand. */
  ready: boolean;
  /** Between games: how long the break lasts, before anyone goes for the ball (s, 0 = none), and what each has done with theirs (drink, towel; after the match, the winner's celebrations). */
  rest: number;
  rested: [number, number];
}

export type Handling = 'pickup' | 'throw' | 'catch' | 'knock';

/** A beat before anyone goes for the ball. */
const BEAT = 0.25;
const FETCH_PACE = 5;
const CARRY_PACE = 4.4;
const WALK_PACE = 3.8;
/** Close enough to pick it up, and low enough to reach. */
const PICKUP = 0.6;
const PICKUP_TOP = 1.3;
/** Getting it into the hand takes this long. */
const TO_HAND = 0.28;
/** It's the server's ball unless the other player would get there this much sooner: saves a throw. */
const FAVOUR = 0.25;
/** On the mark: this close, and nearly still. */
const ON_MARK = 0.12;
/** Whatever happens, the next serve starts by now (s). */
export const GIVE_UP = 6;
/** The break between games (s). */
export const BREAK_TIME = 9;
/** Where they go for it: by the back wall, where their things are. */
const REST_SPOTS: readonly [Spot, Spot] = [{ x: 2.3, z: 8.7 }, { x: 4.1, z: 8.7 }];
/** Hands clasped for this long. */
const SHAKE = 0.9;
/** After the handshake there's this long before the replay or the results (s). */
export const KNOCK_TIME = 4.5;
/** Where the loser has a knock: just in front of the T. */
const KNOCK_SPOT: Spot = { x: 2.9, z: 4.7 };
/** Meanwhile the winner does these, drifting clear to whichever side they're on. */
const JOY: readonly ActKind[] = ['bigFist', 'armsUp', 'fist'];
const JOY_SPOTS: readonly [Spot, Spot] = [{ x: 1.2, z: 6.8 }, { x: 5.2, z: 6.8 }];
/** They stand this far to the left of the ball, and just behind it. */
const KNOCK_SIDE = 0.62;
const KNOCK_BEHIND = 0.1;
/** Dropping the ball to hit it takes this long; the racket goes back this long before a hit. */
const DROP_TIME = 0.55;
const KNOCK_PREP = 0.4;

export function newBetween(to: number, rest = 0): Between {
  return { t: 0, phase: 'loose', holder: -1, to, meet: null, replan: 0, from: [0, 0, 0], u: 0, dur: 0, mid: null, shook: 0, hits: 0, ready: false, rest, rested: [0, 0] };
}

/** Where a player holds the ball while they walk: out in front, to one side. */
export function handOf(p: Player): V3 {
  const [c, s] = [Math.cos(p.facing), Math.sin(p.facing)];
  const [right, ahead] = [-0.24, 0.38];
  return [
    clamp(p.x + c * right + s * ahead, 0.05, COURT.width - 0.05),
    1.0,
    clamp(p.z + s * right - c * ahead, 0.05, COURT.length - 0.05),
  ];
}

/** How long before this player can set off (s): lying on the floor, or making a point of something. */
export function busyFor(p: Player): number {
  const dive = p.dive ? PLAYER.diveTime - p.dive.t : 0;
  const act = p.act ? (ACT_STAND[p.act.kind] ?? 0) - p.act.t : 0;
  return Math.max(0, dive, act);
}

/** When and where each player could first pick the ball up, running a copy of it forward. */
export function whoCanFetch(ball: Ball, players: readonly Player[]): { t: number; x: number; z: number }[] {
  const b = ball.copy();
  const DT = 1 / 60;
  const found: ({ t: number; x: number; z: number } | null)[] = players.map(() => null);
  const lag = players.map((p) => busyFor(p) + 0.15);
  for (let i = 0; i < 300 && found.includes(null); i++) {
    b.step(DT, null);
    if (b.y > PICKUP_TOP) continue;
    players.forEach((p, k) => {
      const pace = Math.min(FETCH_PACE, PLAYER.maxSpeed * p.speedMul);
      const t = (i + 1) * DT;
      if (!found[k] && Math.max(0, Math.hypot(b.x - p.x, b.z - p.z) - PICKUP * 0.8) <= pace * Math.max(0, t - lag[k])) found[k] = { t, x: b.x, z: b.z };
    });
  }
  return found.map((f) => f ?? { t: 99, x: b.x, z: b.z });
}

/** Walk toward a spot, pulling up as they get there and stepping round the other player. */
function walk(p: Player, other: Player, to: Spot, pace: number): PlayerIntent {
  let dx = to.x - p.x;
  let dz = to.z - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.04) return NO_INTENT;
  dx /= d;
  dz /= d;
  const ox = other.x - p.x;
  const oz = other.z - p.z;
  const ahead = ox * dx + oz * dz;
  const across = ox * dz - oz * dx;
  if (ahead > 0 && ahead < Math.min(1.4, d) && Math.abs(across) < 0.7) {
    // Pass on the open side; dead ahead, both keep to the same hand.
    const s = across > 0.02 ? -1 : 1;
    const k = 0.9 * (1 - Math.abs(across) / 0.9);
    [dx, dz] = [dx + dz * s * k, dz - dx * s * k];
    const l = Math.hypot(dx, dz);
    dx /= l;
    dz /= l;
  }
  const k = Math.min(1, Math.min(pace, 0.2 + 5.5 * d) / (PLAYER.maxSpeed * p.speedMul));
  return { ...NO_INTENT, mx: dx * k, mz: dz * k };
}

const bearing = (p: Player, to: Spot) => Math.atan2(to.x - p.x, -(to.z - p.z));

/** In the break between games. */
export const resting = (b: Between) => b.t < b.rest;

/** That's enough of a break: back to it. */
export function endRest(b: Between, players: readonly Player[]): void {
  if (!resting(b)) return;
  b.rest = b.t;
  for (const p of players) if (p.act?.kind === 'drink' || p.act?.kind === 'towel') p.endAct();
}

/** To the back of the court for a drink and a towel. Player 2 starts with the towel, so they don't move as one. */
function rest(b: Between, players: readonly [Player, Player]): [PlayerIntent, PlayerIntent] {
  return players.map((p, i) => {
    p.relaxed = true;
    p.faceAt = null;
    if (busyFor(p) > 0) {
      if (!p.dive) p.faceAt = Math.PI;
      return NO_INTENT;
    }
    const spot = REST_SPOTS[i];
    const d = Math.hypot(spot.x - p.x, spot.z - p.z);
    if (d < 0.5) p.faceAt = Math.PI;
    if (d < ON_MARK && p.speed() < 0.4 && !p.act && b.rested[i] < 2) {
      const act = (b.rested[i] + i) % 2 === 0 ? 'drink' : 'towel';
      if (b.t + ACT_TIME[act] <= b.rest) {
        p.startAct(act);
        b.rested[i]++;
      }
    }
    return walk(p, players[1 - i], spot, WALK_PACE);
  }) as [PlayerIntent, PlayerIntent];
}

/** Before the players move: who does what this step. */
export function steerBetween(b: Between, ball: Ball, players: readonly [Player, Player], spots: readonly [Spot, Spot], over: boolean, dt: number): [PlayerIntent, PlayerIntent] {
  b.t += dt;
  if (resting(b)) return rest(b, players);
  const knock = over && shaken(b);
  if (knock) b.holder = 1 - b.to;
  if ((!over || knock) && b.phase === 'loose' && b.t >= b.rest + BEAT) {
    b.replan -= dt;
    if (b.replan <= 0) {
      b.replan = 0.1;
      const can = whoCanFetch(ball, players);
      if (b.holder < 0) b.holder = can[1 - b.to].t < can[b.to].t - FAVOUR ? 1 - b.to : b.to;
      b.meet = { x: can[b.holder].x, z: can[b.holder].z };
    }
  }
  if (over && !b.mid && players.every((p) => busyFor(p) === 0)) {
    const [p, q] = players;
    b.mid = { x: clamp((p.x + q.x) / 2, 1, COURT.width - 1), z: clamp((p.z + q.z) / 2, 1, COURT.length - 1.2) };
    // Racquets out of the way as they walk up: you shake with the right.
    for (const a of players) a.startAct('swap');
  }
  return players.map((p, i) => {
    const other = players[1 - i];
    p.relaxed = true;
    p.faceAt = null;
    const joy = knock && i === b.to;
    if (joy && !p.act) p.startAct(JOY[b.rested[i]++ % JOY.length]);
    if (busyFor(p) > 0) {
      if (!p.dive) p.faceAt = Math.PI;
      return NO_INTENT;
    }
    if (joy) {
      const to = JOY_SPOTS[p.x < COURT.width / 2 ? 0 : 1];
      if (Math.hypot(to.x - p.x, to.z - p.z) < 0.9) p.faceAt = Math.PI;
      return walk(p, other, to, WALK_PACE);
    }
    if (knock && b.phase !== 'loose') {
      const to = b.phase === 'knock' ? { x: b.from[0] - KNOCK_SIDE, z: b.from[2] + KNOCK_BEHIND } : KNOCK_SPOT;
      if (Math.hypot(to.x - p.x, to.z - p.z) < 1.5) p.faceAt = 0;
      return walk(p, other, to, b.phase === 'knock' ? FETCH_PACE : CARRY_PACE);
    }
    if (over && !knock) {
      if (!b.mid) return NO_INTENT;
      const left = p.x < other.x || (p.x === other.x && i === 0);
      const to = { x: b.mid.x + (left ? -0.42 : 0.42), z: b.mid.z };
      if (Math.hypot(to.x - p.x, to.z - p.z) < 0.6) p.faceAt = left ? Math.PI / 2 : -Math.PI / 2;
      return b.shook > 0 ? NO_INTENT : walk(p, other, to, WALK_PACE);
    }
    if (b.holder < 0) return NO_INTENT;
    if (b.phase === 'loose' && i === b.holder) {
      // Pull up just short, so it's in front of them to pick up.
      const m = b.meet ?? ball;
      const d = Math.hypot(m.x - p.x, m.z - p.z);
      const k = Math.max(0, d - 0.35) / Math.max(d, 1e-3);
      if (d < 0.8) p.faceAt = bearing(p, m);
      return walk(p, other, { x: p.x + (m.x - p.x) * k, z: p.z + (m.z - p.z) * k }, FETCH_PACE);
    }
    const mine = b.phase === 'carry' && b.holder === i;
    const spot = spots[i];
    if (mine && i !== b.to) p.faceAt = bearing(p, other);
    else if (b.phase === 'throw') p.faceAt = i === b.to ? bearing(p, ball) : p.act?.kind === 'throw' ? bearing(p, other) : null;
    if (p.faceAt === null && Math.hypot(spot.x - p.x, spot.z - p.z) < 0.9) p.faceAt = 0;
    // Bending down for it, or about to throw: not at full tilt.
    const slow = mine && (b.u < b.dur || i !== b.to);
    return walk(p, other, spot, slow ? 1.2 : mine ? CARRY_PACE : WALK_PACE);
  }) as [PlayerIntent, PlayerIntent];
}

const smooth = (u: number) => u * u * (3 - 2 * u);

/** After they've moved: pick up, carry, throw and catch. Returns what just happened to the ball, if anything. */
export function handleBall(b: Between, ball: Ball, players: readonly [Player, Player], over: boolean, dt: number): { what: Handling; player: number } | null {
  if (over && !shaken(b)) {
    shakeHands(b, players, dt);
    return null;
  }
  if (b.phase === 'knock') return knockOn(b, ball, players[b.holder], dt);
  if (b.phase === 'loose') {
    const p = players[b.holder];
    if (!p || busyFor(p) > 0 || p.act?.kind === 'swap' || ball.y > PICKUP_TOP || Math.hypot(ball.x - p.x, ball.z - p.z) > PICKUP) return null;
    b.phase = 'carry';
    b.from = [ball.x, ball.y, ball.z];
    b.u = 0;
    b.dur = TO_HAND;
    ball.held = true;
    p.startAct(ball.y < 0.6 ? 'scoop' : 'catch');
    p.handAt = b.from;
    return { what: 'pickup', player: b.holder };
  }
  b.u += dt;
  const k = b.dur > 0 ? clamp(b.u / b.dur, 0, 1) : 1;
  if (b.phase === 'carry') {
    const p = players[b.holder];
    const h = handOf(p);
    // In toward the body first, then up.
    const e = 1 - (1 - k) * (1 - k);
    ball.set(b.from[0] + (h[0] - b.from[0]) * e, b.from[1] + (h[1] - b.from[1]) * smooth(k), b.from[2] + (h[2] - b.from[2]) * e);
    p.handAt = [ball.x, ball.y, ball.z];
    if (over) {
      const set = Math.hypot(KNOCK_SPOT.x - p.x, KNOCK_SPOT.z - p.z) < ON_MARK && p.speed() < 0.5 && Math.abs(p.facing) < 0.4;
      if (k === 1 && set) dropToHit(b, ball, p);
      return null;
    }
    const to = players[b.to];
    if (b.holder === b.to || k < 1 || busyFor(to) > 0) return null;
    // Turned to face them: throw it over.
    const off = Math.abs(Math.atan2(Math.sin(bearing(p, to) - p.facing), Math.cos(bearing(p, to) - p.facing)));
    if (off > 0.7 && b.u < b.dur + 0.4) return null;
    const d = Math.hypot(to.x - p.x, to.z - p.z);
    b.phase = 'throw';
    b.from = [ball.x, ball.y, ball.z];
    b.u = 0;
    b.dur = clamp(0.3 + d * 0.08, 0.4, 0.85);
    p.handAt = null;
    p.startAct('throw');
    return { what: 'throw', player: b.holder };
  }
  // In the air, homing on the catcher's hand wherever they've got to.
  const to = players[b.to];
  const h = handOf(to);
  const rise = 0.35 + 0.1 * Math.hypot(h[0] - b.from[0], h[2] - b.from[2]);
  ball.set(b.from[0] + (h[0] - b.from[0]) * k, b.from[1] + (h[1] - b.from[1]) * k + 4 * rise * k * (1 - k), b.from[2] + (h[2] - b.from[2]) * k);
  if (b.dur - b.u < 0.2) {
    to.handAt = [ball.x, ball.y, ball.z];
    if (to.act?.kind !== 'catch') to.startAct('catch');
  }
  if (k < 1) return null;
  b.phase = 'carry';
  b.holder = b.to;
  b.from = h;
  b.u = b.dur = 0;
  return { what: 'catch', player: b.to };
}

function shakeHands(b: Between, [p, q]: readonly [Player, Player], dt: number): void {
  if (!b.mid || b.shook > SHAKE) return;
  if (b.shook === 0) {
    const near = Math.abs(Math.abs(p.x - q.x) - 0.84) < 0.16 && Math.abs(p.z - q.z) < 0.16 && p.speed() < 0.6 && q.speed() < 0.6;
    if (!near || p.act?.kind === 'swap' || q.act?.kind === 'swap') return;
    for (const a of [p, q]) a.startAct('shake');
  }
  b.shook += dt;
  const done = b.shook > SHAKE;
  // Up and down, twice.
  const y = 1.05 + 0.04 * Math.sin(b.shook * 14);
  if (done) for (const a of [p, q]) a.startAct('swap');
  for (const a of [p, q]) a.handAt = done ? null : [(p.x + q.x) / 2, y, (p.z + q.z) / 2];
}

/** Let it fall out of the hand, to the racket side. */
function dropToHit(b: Between, ball: Ball, p: Player): void {
  b.phase = 'knock';
  b.from = [p.x + KNOCK_SIDE, 0.75, p.z - KNOCK_BEHIND];
  b.u = 0;
  b.dur = DROP_TIME;
  p.handAt = null;
  ball.held = false;
  const [x, y, z] = b.from;
  const T = DROP_TIME;
  ball.set(ball.x, ball.y, ball.z, (x - ball.x) / T, (y - ball.y) / T + 0.5 * ball.phys.gravity * T, (z - ball.z) / T);
}

/** Gentle drives to themselves, each hit at the top of the bounce. The ball flies as it does in play. */
function knockOn(b: Between, ball: Ball, p: Player, dt: number): { what: Handling; player: number } | null {
  b.u += dt;
  if (!p.anim && b.dur - b.u <= KNOCK_PREP) p.anim = { kind: 'drive', side: 1, phase: 'prep', t: 0, contactY: b.from[1] };
  if (b.u < b.dur) return null;
  const next = Math.hypot(ball.x - p.x, ball.z - p.z) > 1.3 ? null : knockShot(ball, b.hits);
  if (!next) {
    // Got away from them: go and get it.
    p.anim = null;
    b.phase = 'loose';
    b.meet = null;
    return null;
  }
  p.startSwing('drive', 1, ball.y);
  b.hits++;
  b.from = next.at;
  b.u = 0;
  b.dur = next.t;
  return { what: 'knock', player: p.id };
}

/** Hits the ball up the middle; when and where it's next at the top of its bounce. */
function knockShot(ball: Ball, hits: number): { t: number; at: V3 } | null {
  const spec = { kind: 'aim' as const, xLand: 3.45 + 0.15 * (hits % 3), zLand: 3.5, ty: 1.8 + 0.1 * (hits % 2), err: 0 };
  const v = solveShot(ball, spec, ball.phys, Math.sqrt(ball.phys.gravity / GRAVITY));
  ball.set(ball.x, ball.y, ball.z, v.vx, v.vy, v.vz);
  const c = ball.copy();
  const DT = 1 / 120;
  const events: BallEvent[] = [];
  let bounced = false;
  for (let i = 1; i < 480; i++) {
    events.length = 0;
    c.step(DT, events);
    bounced ||= events.some((e) => e.surface === 'floor');
    if (bounced && c.vy <= 0) return { t: i * DT, at: [c.x, c.y, c.z] };
  }
  return null;
}

/** The knock after the match: when and where this player will meet the ball, for drawing the swing. */
export function knockContact(b: Between | null, p: Player): { t: number; x: number; y: number; z: number } | null {
  if (b?.phase !== 'knock' || p.id !== b.holder) return null;
  return { t: Math.max(0, b.dur - b.u), x: b.from[0], y: b.from[1], z: b.from[2] };
}

/** The match is over and they've shaken on it. */
export const shaken = (b: Between) => b.shook > SHAKE;

/** The ball is where it should be, and so is everyone. */
export function allReady(b: Between, players: readonly Player[], spots: readonly Spot[]): boolean {
  return b.phase === 'carry' && b.holder === b.to && b.u >= b.dur
    && players.every((p, i) => !p.dive && Math.hypot(p.x - spots[i].x, p.z - spots[i].z) < ON_MARK && p.speed() < 0.8 && Math.abs(p.facing) < 0.5);
}
