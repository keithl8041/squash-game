import { mulberry32, type Rng } from '../engine/math';
import { Walker, type Customer, type Drink, type Spot } from './barLife';

/**
 * Two members playing pool in the bar, with a drink on the go. The balls are a
 * small simulation of their own; the players pick a shot, walk round to it, get
 * down, and miss a fair few. When a game's over they go, and the next couple
 * put a coin in the table for the balls. Purely cosmetic; `clubhouse.ts` draws it.
 */

/** Middle of the table, half its playing surface, the rail round it and its height (m). */
export const POOL = { x: -1.7, z: 7.95, halfW: 0.86, halfD: 0.44, rail: 0.09, height: 0.8 } as const;
/** Balls a touch over life size, so you can see them from the court. */
export const BALL_R = 0.034;
export const POCKETS: readonly Spot[] = [-1, 0, 1].flatMap((i) => [-1, 1].map((j) => ({ x: i * POOL.halfW, z: j * (POOL.halfD + (i ? 0 : 0.015)) })));
const POCKET_R = 0.076;
/** Slowing down (m/s²), and speed kept off a cushion and in a collision. */
const ROLL = 0.38;
const CUSHION = 0.78;
const CLICK = 0.95;
const STEP = 1 / 240;
/** How far out from the cloth they stand. */
const [OUT_X, OUT_Z] = [POOL.halfW + POOL.rail + 0.32, POOL.halfD + POOL.rail + 0.32];
/** Where the glasses stand while their owners are at the table. */
export const LEDGE: Spot = { x: -0.63, z: 6.6 };
/** The coin slide, on the long side facing us: from the middle of the table, and its height. */
export const SLOT = { x: 0.6, y: 0.68 } as const;
/** Where they stand to pay, side-on to it. */
const PAY_AT: Spot = { x: SLOT.x - 0.46, z: OUT_Z };
/** Off the left of the picture, where couples come from and go to, and the ways between there and the table. */
const AWAY = -10.2;
const WAY_IN = 5.35;
const WAY_OUT = 4.85;
const BAULK = -0.45;
const SPOT = 0.38;

/** Position from the middle of the table. Ball 0 is the cue ball, 1–7 red, 8 the black, 9–15 yellow. */
export interface PoolBall extends Spot {
  vx: number;
  vz: number;
  down: boolean;
}

export type Side = 'red' | 'yellow';
const sideOf = (n: number): Side | null => (n >= 1 && n <= 7 ? 'red' : n >= 9 ? 'yellow' : null);

/** The balls on the cloth. */
export class PoolBalls {
  readonly balls: PoolBall[] = Array.from({ length: 16 }, () => ({ x: 0, z: 0, vx: 0, vz: 0, down: true }));
  /** Potted since the last shot. */
  potted: number[] = [];

  /** Put the first `n` of a full rack out, and the cue ball. */
  rack(n = 15): void {
    // The black in the middle of the third row.
    const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 6, 13, 7, 14, 15];
    let i = 0;
    for (let row = 0; row < 5; row++) {
      for (let k = 0; k <= row; k++, i++) {
        Object.assign(this.balls[order[i]], { x: SPOT + row * BALL_R * 1.75, z: (k - row / 2) * BALL_R * 2.02, vx: 0, vz: 0, down: i >= n });
      }
    }
    this.spotCue();
  }

  /** The cue ball back in baulk, clear of anything there. */
  spotCue(): void {
    const cue = this.balls[0];
    const clear = (z: number) => this.balls.every((b, i) => i === 0 || b.down || Math.hypot(b.x - BAULK, b.z - z) > BALL_R * 2.1);
    Object.assign(cue, { x: BAULK, z: [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3].find(clear) ?? 0.4, vx: 0, vz: 0, down: false });
  }

  get moving(): boolean {
    return this.balls.some((b) => !b.down && (b.vx !== 0 || b.vz !== 0));
  }

  update(dt: number): void {
    for (let left = dt; left > 1e-9 && this.moving; left -= STEP) this.step(Math.min(STEP, left));
  }

  private step(h: number): void {
    const { balls } = this;
    balls.forEach((b, i) => {
      if (b.down) return;
      const v = Math.hypot(b.vx, b.vz);
      const k = Math.max(0, v - ROLL * h) / (v || 1);
      b.vx *= k;
      b.vz *= k;
      b.x += b.vx * h;
      b.z += b.vz * h;
      if (POCKETS.some((p) => Math.hypot(b.x - p.x, b.z - p.z) < POCKET_R)) {
        Object.assign(b, { vx: 0, vz: 0, down: true });
        this.potted.push(i);
        return;
      }
      const [mx, mz] = [POOL.halfW - BALL_R, POOL.halfD - BALL_R];
      if (Math.abs(b.x) > mx) {
        b.x = Math.sign(b.x) * mx;
        b.vx *= -CUSHION;
      }
      if (Math.abs(b.z) > mz) {
        b.z = Math.sign(b.z) * mz;
        b.vz *= -CUSHION;
      }
    });
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.down) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.down) continue;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const d = Math.hypot(dx, dz);
        if (d >= BALL_R * 2 || d === 0) continue;
        const [nx, nz] = [dx / d, dz / d];
        const gap = (BALL_R * 2 - d) / 2;
        a.x -= nx * gap;
        a.z -= nz * gap;
        b.x += nx * gap;
        b.z += nz * gap;
        const into = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (into <= 0) continue;
        const p = (into * (1 + CLICK)) / 2;
        a.vx -= p * nx;
        a.vz -= p * nz;
        b.vx += p * nx;
        b.vz += p * nz;
      }
    }
  }

  /** Nothing in the way of a ball going from `a` to `b`. */
  clear(a: Spot, b: Spot, but: number[]): boolean {
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const len2 = dx * dx + dz * dz || 1;
    return this.balls.every((o, i) => {
      if (o.down || but.includes(i)) return true;
      const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / len2));
      return Math.hypot(a.x + dx * t - o.x, a.z + dz * t - o.z) > BALL_R * 1.98;
    });
  }
}

/** Which way to hit the cue ball, and how hard. */
export interface Shot {
  dx: number;
  dz: number;
  speed: number;
}

/** The best pot on, or failing that the nearest of theirs to roll up to. */
export function chooseShot(t: PoolBalls, on: number[]): Shot {
  const cue = t.balls[0];
  let best: Shot | null = null;
  let bestScore = 0;
  for (const n of on) {
    const b = t.balls[n];
    for (const p of POCKETS) {
      const toPocket = Math.hypot(p.x - b.x, p.z - b.z);
      const [ux, uz] = [(p.x - b.x) / toPocket, (p.z - b.z) / toPocket];
      const ghost = { x: b.x - ux * BALL_R * 2, z: b.z - uz * BALL_R * 2 };
      const run = Math.hypot(ghost.x - cue.x, ghost.z - cue.z);
      if (run < 0.01) continue;
      const [dx, dz] = [(ghost.x - cue.x) / run, (ghost.z - cue.z) / run];
      const straight = dx * ux + dz * uz;
      if (straight < 0.35 || !t.clear(cue, ghost, [0, n]) || !t.clear(b, p, [0, n])) continue;
      // Shots from our side of the table hide it from us: they'd rather not.
      const score = (straight / (0.6 + run + toPocket)) * (dz < -0.55 ? 0.6 : 1);
      if (score <= bestScore) continue;
      bestScore = score;
      best = { dx, dz, speed: Math.min(3.2, Math.sqrt(2 * ROLL * (run + toPocket / straight ** 2)) + 0.6) };
    }
  }
  if (best) return best;
  const dist = (n: number) => Math.hypot(t.balls[n].x - cue.x, t.balls[n].z - cue.z);
  const target = [...on].sort((a, b) => dist(a) - dist(b)).sort((a, b) => Number(t.clear(cue, t.balls[b], [0, b])) - Number(t.clear(cue, t.balls[a], [0, a])))[0];
  const d = dist(target) || 1;
  return { dx: (t.balls[target].x - cue.x) / d, dz: (t.balls[target].z - cue.z) / d, speed: 1.3 };
}

/** Where to stand to hit the cue ball that way: behind it, at the edge of the table. */
export function standFor(cue: Spot, dx: number, dz: number): Spot {
  const back = Math.min(dx ? (OUT_X + Math.sign(dx) * cue.x) / Math.abs(dx) : Infinity, dz ? (OUT_Z + Math.sign(dz) * cue.z) / Math.abs(dz) : Infinity);
  return { x: cue.x - dx * back, z: cue.z - dz * back };
}

/** Round the table by the shorter way, both ends at its edge. */
export function wayRound(from: Spot, to: Spot): Spot[] {
  const [w, d] = [OUT_X * 2, OUT_Z * 2];
  const total = 2 * (w + d);
  const along = (p: Spot): number => {
    const gaps = [Math.abs(p.z + OUT_Z), Math.abs(p.x - OUT_X), Math.abs(p.z - OUT_Z), Math.abs(p.x + OUT_X)];
    switch (gaps.indexOf(Math.min(...gaps))) {
      case 0: return p.x + OUT_X;
      case 1: return w + p.z + OUT_Z;
      case 2: return w + d + OUT_X - p.x;
      default: return 2 * w + d + OUT_Z - p.z;
    }
  };
  const corners: [number, Spot][] = [[0, { x: -OUT_X, z: -OUT_Z }], [w, { x: OUT_X, z: -OUT_Z }], [w + d, { x: OUT_X, z: OUT_Z }], [2 * w + d, { x: -OUT_X, z: OUT_Z }]];
  const [a, b] = [along(from), along(to)];
  const cw = (b - a + total) % total;
  const way = cw <= total / 2 ? 1 : -1;
  const far = way === 1 ? cw : total - cw;
  const past = corners.map(([s, at]) => ({ at, s: (way * (s - a) + total * 2) % total })).filter((c) => c.s > 0.001 && c.s < far - 0.001);
  return [...past.sort((p, q) => p.s - q.s).map((c) => c.at), to];
}

const world = (p: Spot): Spot => ({ x: POOL.x + p.x, z: POOL.z + p.z });
const local = (p: Spot): Spot => ({ x: p.x - POOL.x, z: p.z - POOL.z });

const STROLL = 1.25;
const SIP = 2;

/** One of the two playing. */
export class PoolPlayer extends Walker implements Customer {
  /** Off the table: at rest by the ledge, or gone for another drink. */
  errand: 'none' | 'toBar' | 'atBar' | 'back' | 'arriving' | 'leaving' = 'none';
  level: number;
  /** Their cue is in their hand, not leaning on the ledge. */
  cue = true;
  /** Their glass is in their hand, not on the ledge. */
  holding = false;
  readonly served = false;
  side: Side | null = null;
  /** Before they set off (s). */
  private pause = 0;
  private sipT = -1;
  private sipFrom = 0;
  private wait: number;

  constructor(
    readonly seat: { drink: Drink },
    /** Where they stand when it isn't their turn, and their place at the bar. */
    readonly rest: Spot,
    private readonly bar: Spot,
    private readonly rng: Rng,
    /** Which of the members this is. */
    readonly who: number,
  ) {
    super(rest, 'front');
    this.level = 0.5 + 0.5 * rng();
    this.wait = 2 + 3 * rng();
  }

  get sip(): number {
    return this.sipT < 0 ? 0 : Math.min(1, Math.sin((this.sipT / SIP) * Math.PI) * 1.6);
  }

  /** Actually on the move, rather than about to be. */
  get striding(): boolean {
    return this.walking && this.pause <= 0;
  }

  /** A glass in their hand. */
  get glass(): boolean {
    return this.holding || (this.errand !== 'none' && this.errand !== 'atBar');
  }

  get resting(): boolean {
    return this.errand === 'none' && !this.walking && this.x === this.rest.x && this.z === this.rest.z;
  }

  /** Off round the table to `to` (from its middle). */
  goTo(to: Spot): void {
    this.holding = false;
    this.sipT = -1;
    const here = local(this);
    const edge = { x: Math.max(-OUT_X, Math.min(OUT_X, here.x)), z: Math.max(-OUT_Z, Math.min(OUT_Z, here.z)) };
    const inside = Math.abs(edge.x) < OUT_X - 0.001 && Math.abs(edge.z) < OUT_Z - 0.001;
    this.path = [edge, ...wayRound(inside ? { x: edge.x, z: -OUT_Z } : edge, to)].map(world);
  }

  goAndRest(): void {
    const by = { x: Math.min(OUT_X, local(this.rest).x), z: -OUT_Z };
    this.goTo(by);
    this.path.push(this.rest);
  }

  /** Walking. True once they're there. */
  move(dt: number): boolean {
    if (this.pause > 0) {
      this.pause -= dt;
      return false;
    }
    return this.walk(dt, STROLL);
  }

  /** Back by the ledge: pick up the glass and the cue. */
  settle(): void {
    this.errand = 'none';
    this.face = 'front';
    this.holding = true;
    this.cue = true;
    this.wait = 1.5 + 2 * this.rng();
  }

  /** In from the left with a fresh drink, after a moment. */
  arrive(after: number): void {
    Object.assign(this, { x: AWAY, z: WAY_IN, face: 1, level: 1, cue: false, errand: 'arriving', pause: after });
    this.path = [{ x: -1.6, z: WAY_IN }, this.rest];
  }

  /** That's them done: off they go, glass in hand. */
  leave(after: number): void {
    Object.assign(this, { cue: false, errand: 'leaving', pause: after });
    this.sipT = -1;
    this.path = [{ x: -1.6, z: WAY_OUT }, { x: AWAY, z: WAY_OUT }];
  }

  /** Not their turn: over to the ledge, a sip now and then, and up for another when it's gone (one at a time: `barFree`). True when they're ordering. */
  idle(dt: number, busy: boolean, barFree: boolean): boolean {
    if (this.walking) {
      if (!this.move(dt)) return false;
      if (this.errand === 'toBar') {
        this.errand = 'atBar';
        this.face = 'back';
        return true;
      }
      this.settle();
      return false;
    }
    if (this.errand === 'atBar') return false;
    this.holding = true;
    if (this.sipT >= 0) {
      this.sipT += dt;
      this.level = Math.max(0, this.sipFrom - 0.12 * Math.min(1, Math.max(0, this.sipT - 0.5)));
      if (this.sipT < SIP) return false;
      this.sipT = -1;
      if (this.level < 0.08) this.level = 0;
      this.wait = 3 + 4 * this.rng();
    } else if (!busy && (this.wait -= dt) <= 0) {
      if (this.level > 0) {
        this.sipT = 0;
        this.sipFrom = this.level;
      } else if (barFree) {
        this.errand = 'toBar';
        this.cue = false;
        this.holding = false;
        this.path = [{ x: -1.5, z: 5.2 }, { x: this.bar.x, z: 4.85 }, this.bar];
      }
    }
    return false;
  }

  /** Here's your drink. */
  take(): void {
    this.level = 1;
    this.errand = 'back';
    this.path = [{ x: this.bar.x, z: 4.85 }, { x: -1.5, z: 5.2 }, this.rest];
  }
}

/** Times (s): chalking up, getting down, feathering the cue, and staying down after. */
const CHALK = 1.5;
const GET_DOWN = 0.5;
const FEATHER = 1.7;
const STAY_DOWN = 0.5;
const RACK = 2.6;
/** Paying: finding a coin, reaching for the slot, pushing the slide home and letting it out, with the balls dropping as it goes in. */
const PAY = { found: 0.7, there: 1.3, push: 1.8, home: 2.1, out: 2.5, done: 3.3 } as const;
/** How fast the balls left at the end are rolled in (m/s). */
const CLEAR = 1.8;
const DRINKS: readonly (readonly [Drink, Drink])[] = [['stout', 'white'], ['red', 'stout'], ['stout', 'stout']];
/** Who might be playing, two by two. */
export const COUPLES = DRINKS.length;
const RESTS: readonly Spot[] = [{ x: -1.02, z: 6.4 }, { x: -0.24, z: 6.3 }];
const PLACES: readonly Spot[] = [{ x: -5.05, z: 4.4 }, { x: -4.05, z: 4.4 }];
const ramp = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));

export class PoolGame {
  readonly table = new PoolBalls();
  players: readonly [PoolPlayer, PoolPlayer];
  /** The last two, on their way out. */
  leavers: readonly PoolPlayer[] = [];
  /** Games won from each end of the ledge, and coins taken (for tests). */
  readonly won: [number, number] = [0, 0];
  coins = 0;
  /** Potted balls, held in the table until someone pays, in the order they went down. */
  readonly tray: number[] = [];
  private couple = 0;
  /** What whoever's at the table is up to. */
  state: 'thinking' | 'walking' | 'chalking' | 'down' | 'watching' | 'over' | 'changing' | 'toCoin' | 'paying' | 'toRack' | 'racking' = 'thinking';
  turn: 0 | 1 = 0;
  shot: Shot = { dx: 1, dz: 0, speed: 5 };
  private t = 0;
  private struck = 0;
  private breaking = true;
  private readonly rng = mulberry32(29);

  constructor() {
    this.players = this.pair();
    this.table.rack();
  }

  private pair(): [PoolPlayer, PoolPlayer] {
    const one = (i: 0 | 1) => new PoolPlayer({ drink: DRINKS[this.couple][i] }, RESTS[i], PLACES[i], this.rng, this.couple * 2 + i);
    return [one(0), one(1)];
  }

  /** At the coin slot: how far the hand's out to it, how far in the slide is (both 0..1), and whether the coin's still in their fingers. */
  get paying(): { reach: number; push: number; coin: boolean } | null {
    if (this.state !== 'paying') return null;
    const { t } = this;
    return {
      reach: Math.min(ramp(t, PAY.found, PAY.there), 1 - ramp(t, PAY.out, PAY.done)),
      push: Math.min(ramp(t, PAY.push, PAY.home), 1 - ramp(t, PAY.home, PAY.out)),
      coin: t > PAY.found * 0.6 && t < PAY.push,
    };
  }

  /** The balls running out of the tray once it's paid for, 0..1. */
  get dropping(): number {
    return this.state === 'paying' ? ramp(this.t, PAY.home, PAY.done) : 0;
  }

  get shooter(): PoolPlayer {
    return this.players[this.turn];
  }

  /** How far down over the cue the shooter is (0..1). */
  get bend(): number {
    if (this.state === 'racking') return Math.min(1, this.t / 0.4, (RACK - this.t) / 0.4) * 0.8;
    if (this.state === 'down') return Math.min(1, this.t / GET_DOWN);
    return this.state === 'watching' ? Math.max(0, Math.min(1, 1 - (this.t - STAY_DOWN) / 0.5)) : 0;
  }

  /** How far back the cue is drawn (m); less than nothing is the follow-through. */
  get pull(): number {
    if (this.state === 'watching') return -0.12;
    if (this.state !== 'down' || this.t < GET_DOWN) return 0.04;
    const t = this.t - GET_DOWN;
    // Three little strokes, then a longer one back.
    return t < 1.2 ? 0.04 + 0.05 * (0.5 - 0.5 * Math.cos((t / 0.4) * 2 * Math.PI)) : 0.04 + 0.13 * Math.min(1, (t - 1.2) / 0.4);
  }

  /** Where the cue ball was struck from: the cue stays there as it rolls away. */
  cueBall: Spot = { x: BAULK, z: 0 };

  /** `busy`: a point's just been won, so nobody starts a shot. Returns anyone who's just ordered a drink. */
  update(dt: number, busy: boolean): PoolPlayer[] {
    const orders: PoolPlayer[] = [];
    for (let left = dt; left > 1e-9; left -= 0.05) {
      const h = Math.min(0.05, left);
      this.table.update(h);
      this.step(h, busy);
      this.collect();
      this.leavers = this.leavers.filter((p) => !p.move(h));
      this.players.forEach((p, i) => {
        if (i !== this.turn || p.errand !== 'none') if (p.idle(h, busy, this.state !== 'over' && this.players[1 - i].errand === 'none')) orders.push(p);
      });
    }
    return orders;
  }

  /** Whoever's turn it is isn't at the bar, and the other one's out of their way. */
  private get wayClear(): boolean {
    const other = this.players[1 - this.turn];
    return this.shooter.errand === 'none' && !this.shooter.walking && !(other.errand === 'none' && other.walking);
  }

  private step(h: number, busy: boolean): void {
    const p = this.shooter;
    this.t += h;
    switch (this.state) {
      case 'thinking': {
        if (busy || !this.wayClear || this.t < 0.6) return;
        this.line();
        p.goTo(standFor(this.table.balls[0], this.shot.dx, this.shot.dz));
        this.go('walking');
        return;
      }
      case 'walking':
        if (!p.move(h)) return;
        this.lookAlong(p);
        this.go(this.rng() < 0.4 ? 'chalking' : 'down');
        return;
      case 'chalking':
        if (this.t > CHALK && !busy) this.go('down');
        return;
      case 'down':
        if (this.t < GET_DOWN + FEATHER) return;
        Object.assign(this.table.balls[0], { vx: this.shot.dx * this.shot.speed, vz: this.shot.dz * this.shot.speed });
        this.table.potted = [];
        this.struck++;
        this.go('watching');
        return;
      case 'watching':
        if (this.table.moving || this.t < 1.2) return;
        this.settle();
        return;
      case 'over': {
        if (busy || this.t < 0.8 || this.rollIn(h)) return;
        // Everyone back by the drinks, then away.
        if (p.walking) {
          if (p.move(h)) p.settle();
        } else if (!p.resting) {
          if (this.wayClear) p.goAndRest();
        } else if (this.players.every((q) => q.resting && q.sip === 0)) this.change();
        return;
      }
      case 'changing':
        if (!this.players.every((q) => q.resting)) this.t = 0;
        if (busy || this.t < 1) return;
        // The cue stays by the drinks: it takes two hands to rack them up.
        p.cue = false;
        p.goTo(PAY_AT);
        this.go('toCoin');
        return;
      case 'toCoin':
        if (!p.move(h)) return;
        p.face = 1;
        this.go('paying');
        return;
      case 'paying':
        if (this.t < PAY.done) return;
        this.coins++;
        this.tray.length = 0;
        p.goTo({ x: OUT_X, z: 0 });
        this.go('toRack');
        return;
      case 'toRack':
        if (!p.move(h)) return;
        p.face = -1;
        this.go('racking');
        return;
      case 'racking':
        this.table.rack(Math.floor(Math.min(1, Math.max(0, (this.t - 0.5) / (RACK - 1))) * 15));
        if (this.t < RACK) return;
        this.table.rack();
        this.breaking = true;
        // One racks, the other breaks.
        this.swap();
        this.go('thinking');
        return;
    }
  }

  /** Balls that have gone down are kept in the table. */
  private collect(): void {
    if (this.state === 'paying' || this.state === 'toRack' || this.state === 'racking') return;
    this.table.balls.forEach((b, n) => {
      if (n && b.down && !this.tray.includes(n)) this.tray.push(n);
    });
  }

  /** Roll whatever's left into the pockets, one at a time. False once there's only the cue ball. */
  private rollIn(h: number): boolean {
    let best: { b: PoolBall; dx: number; dz: number; d: number } | null = null;
    for (const b of this.table.balls.slice(1)) {
      if (b.down) continue;
      for (const p of POCKETS) {
        const d = Math.hypot(p.x - b.x, p.z - b.z);
        if (!best || d < best.d) best = { b, dx: p.x - b.x, dz: p.z - b.z, d };
      }
    }
    if (!best) return false;
    const { b, dx, dz, d } = best;
    const go = CLEAR * h;
    if (d <= go + 0.02) b.down = true;
    else Object.assign(b, { x: b.x + (dx / d) * go, z: b.z + (dz / d) * go });
    return true;
  }

  /** This couple's had their game: off they go, and in come the next. */
  private change(): void {
    this.leavers = this.players;
    this.players.forEach((p, i) => p.leave(i * 1.1));
    this.couple = (this.couple + 1) % COUPLES;
    this.players = this.pair();
    this.players.forEach((p, i) => p.arrive((1 - i) * 1.1));
    this.turn = this.rng() < 0.5 ? 0 : 1;
    this.go('changing');
  }

  private go(state: PoolGame['state']): void {
    this.state = state;
    this.t = 0;
  }

  private lookAlong(p: PoolPlayer): void {
    const { dx, dz } = this.shot;
    p.face = Math.abs(dx) > Math.abs(dz) * 0.8 ? (dx > 0 ? 1 : -1) : dz > 0 ? 'front' : 'back';
  }

  /** What they can go for: their colour, then the black. */
  private on(p: PoolPlayer): number[] {
    const up = this.table.balls.flatMap((b, n) => (n && !b.down ? [n] : []));
    const mine = up.filter((n) => (p.side ? sideOf(n) === p.side : sideOf(n) !== null));
    return mine.length ? mine : [8];
  }

  /** Pick a shot, and don't quite hit it as meant. */
  private line(): void {
    const { rng } = this;
    const cue = this.table.balls[0];
    this.cueBall = { x: cue.x, z: cue.z };
    if (this.breaking) {
      this.breaking = false;
      this.shot = { dx: 1, dz: 0, speed: 4.6 };
    } else this.shot = chooseShot(this.table, this.on(this.shooter));
    const a = Math.atan2(this.shot.dz, this.shot.dx) + (rng() + rng() - 1) * 0.045;
    this.shot = { dx: Math.cos(a), dz: Math.sin(a), speed: this.shot.speed };
  }

  /** The balls have stopped: whose turn is it? */
  private settle(): void {
    const { potted } = this.table;
    const p = this.shooter;
    const other = this.players[1 - this.turn];
    const foul = potted.includes(0);
    if (foul) this.table.spotCue();
    if (potted.includes(8)) {
      // Potting it before the rest of theirs, or going in-off, loses.
      const cleared = p.side !== null && !this.table.balls.some((b, n) => !b.down && sideOf(n) === p.side);
      const winner = cleared && !foul ? p : other;
      this.won[winner === this.players[0] ? 0 : 1]++;
      this.go('over');
      return;
    }
    const first = potted.map(sideOf).find((s) => s !== null);
    if (!p.side && first && !foul) {
      p.side = first;
      other.side = first === 'red' ? 'yellow' : 'red';
    }
    if (foul || !potted.some((n) => sideOf(n) === p.side && p.side)) this.swap();
    this.go('thinking');
  }

  private swap(): void {
    this.shooter.goAndRest();
    this.turn = this.turn === 0 ? 1 : 0;
  }

  /** Shots played (for tests). */
  get shots(): number {
    return this.struck;
  }
}
