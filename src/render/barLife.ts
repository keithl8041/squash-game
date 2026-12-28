import { mulberry32, type Rng } from '../engine/math';

/**
 * Life at the club bar: people sip, run dry, then either go up for another or
 * catch the barman's eye and have one brought over. Who is where, doing what;
 * `clubhouse.ts` draws them. Purely cosmetic.
 */

export type Drink = 'stout' | 'red' | 'white' | 'cup';

export interface Spot {
  x: number;
  z: number;
}

export type Facing = 'front' | 'back' | -1 | 1;

export interface Seat extends Spot {
  face: -1 | 1;
  drink: Drink;
  /** Way from here to a place at the bar. Left out: already standing at it. */
  toBar?: Spot[];
  /** The barman's way here from the end of the counter. */
  toHere?: Spot[];
}

/** Length of a sip, and of pouring most drinks (s). */
const SIP = 2;
const POUR = 3.2;
/** A stout takes two pours: about half, a wait while it settles, then the rest (s). */
const FIRST_POUR = 2.2;
const SETTLE = 4.5;
const TOP_UP = 1.8;
const HALF = 0.55;
const HAND_OVER = 0.7;
/** Walking speeds (m/s). */
const STROLL = 1.25;
const BRISK = 1.6;
/** Where the barman stands to pour: the stout tap, the wine bottles, the coffee machine. */
export const PUMP: Spot = { x: -5.9, z: 2.95 };
export const WINE: Spot = { x: -5, z: 2.95 };
export const COFFEE: Spot = { x: -4.15, z: 2.95 };
const STATION: Record<Drink, Spot> = { stout: PUMP, red: WINE, white: WINE, cup: COFFEE };
/** Round the open end of the counter. */
const COUNTER_END: Spot[] = [{ x: -1.85, z: 2.95 }, { x: -1.85, z: 3.95 }];

/** Anyone the barman pours for. */
export interface Customer extends Spot {
  readonly seat: { drink: Drink; toHere?: Spot[] };
  /** Being brought it, rather than standing at the bar. */
  readonly served: boolean;
  take(): void;
}

export class Walker {
  x: number;
  z: number;
  /** Distance walked (m), for the legs. */
  dist = 0;
  face: Facing;
  path: Spot[] = [];

  constructor(at: Spot, face: Facing) {
    this.x = at.x;
    this.z = at.z;
    this.face = face;
  }

  get walking(): boolean {
    return this.path.length > 0;
  }

  /** Take the path a bit further. True once at the end. */
  protected walk(dt: number, speed: number): boolean {
    let left = speed * dt;
    while (this.path.length && left > 0) {
      const to = this.path[0];
      const [dx, dz] = [to.x - this.x, to.z - this.z];
      const d = Math.hypot(dx, dz);
      if (d > 0.01) this.face = Math.abs(dx) > Math.abs(dz) * 0.6 ? (dx > 0 ? 1 : -1) : dz > 0 ? 'front' : 'back';
      if (d > left) {
        this.x += (dx * left) / d;
        this.z += (dz * left) / d;
        this.dist += left;
        break;
      }
      this.x = to.x;
      this.z = to.z;
      this.dist += d;
      left -= d;
      this.path.shift();
    }
    return !this.path.length;
  }
}

export class Drinker extends Walker {
  state: 'drinking' | 'empty' | 'toBar' | 'waiting' | 'toSeat' = 'drinking';
  /** How full their glass is. */
  level: number;
  private sipT = -1;
  private sipFrom = 0;
  private gulp = 0;
  private wait: number;
  private drinks: number;

  constructor(
    readonly seat: Seat,
    index: number,
    private readonly rng: Rng,
  ) {
    super(seat, seat.face);
    // Everyone's part-way through theirs when we arrive, and they take turns to go up.
    this.level = 0.3 + 0.7 * rng();
    this.wait = 1 + 6 * rng();
    this.drinks = index;
  }

  get seated(): boolean {
    return this.state === 'drinking' || this.state === 'empty' || (this.state === 'waiting' && this.served);
  }

  /** Being brought one, rather than going up. */
  get served(): boolean {
    return this.drinks % 2 === 1 || !this.seat.toBar;
  }

  /** 0..1..0 as the glass goes up to their mouth and down again. */
  get sip(): number {
    return this.sipT < 0 ? 0 : Math.min(1, Math.sin((this.sipT / SIP) * Math.PI) * 1.6);
  }

  /** `busy`: watching the match, so no new sip. True when they want another drink. */
  update(dt: number, busy: boolean): boolean {
    switch (this.state) {
      case 'drinking':
        if (this.sipT >= 0) {
          this.sipT += dt;
          this.level = Math.max(0, this.sipFrom - this.gulp * Math.min(1, Math.max(0, (this.sipT - 0.5) / 1)));
          if (this.sipT < SIP) return false;
          this.sipT = -1;
          this.wait = 4 + 5 * this.rng();
          if (this.level < 0.001) {
            this.state = 'empty';
            this.wait = 1.5 + 2 * this.rng();
          }
        } else if (!busy && (this.wait -= dt) <= 0) {
          this.sipT = 0;
          this.sipFrom = this.level;
          this.gulp = 0.13 + 0.08 * this.rng();
          // No point leaving a dribble.
          if (this.level - this.gulp < 0.08) this.gulp = this.level;
        }
        return false;
      case 'empty':
        if ((this.wait -= dt) > 0) return false;
        if (this.served) {
          this.state = 'waiting';
          return true;
        }
        this.path = [...this.seat.toBar!];
        this.state = 'toBar';
        return false;
      case 'toBar':
        if (!this.walk(dt, STROLL)) return false;
        this.face = 'back';
        this.state = 'waiting';
        return true;
      case 'toSeat':
        if (this.walk(dt, STROLL)) this.settle();
        return false;
      default:
        return false;
    }
  }

  /** Here's your drink. */
  take(): void {
    this.level = 1;
    if (this.served) this.settle();
    else {
      this.path = [...this.seat.toBar!].reverse().slice(1);
      this.path.push(this.seat);
      this.state = 'toSeat';
    }
    this.drinks++;
  }

  private settle(): void {
    this.state = 'drinking';
    this.face = this.seat.face;
    this.wait = 1.5 + 3 * this.rng();
  }
}

/** A drink on its way: how full, whether it's running now, and how much of it is still a swirl of bubbles (stout). */
export interface Pour {
  drink: Drink;
  level: number;
  flowing: boolean;
  cloud: number;
}

/** A drink `t` seconds into being poured, or null once it's ready. */
export function pourAt(drink: Drink, t: number): Pour | null {
  if (drink !== 'stout') return t < POUR ? { drink, level: t / POUR, flowing: true, cloud: 0 } : null;
  if (t < FIRST_POUR) return { drink, level: (HALF * t) / FIRST_POUR, flowing: true, cloud: 1 };
  const settling = t - FIRST_POUR;
  if (settling < SETTLE) return { drink, level: HALF, flowing: false, cloud: 1 - settling / SETTLE };
  const u = (settling - SETTLE) / TOP_UP;
  return u < 1 ? { drink, level: HALF + (1 - HALF) * u, flowing: true, cloud: 0 } : null;
}

export class Barman extends Walker {
  state: 'idle' | 'fetching' | 'pouring' | 'carrying' | 'handing' | 'returning' = 'idle';
  private t = 0;
  private job: Customer | null = null;
  readonly orders: Customer[] = [];

  constructor() {
    super(PUMP, 'front');
  }

  /** The drink being poured. */
  get pouring(): Pour | null {
    return this.state === 'pouring' && this.job ? pourAt(this.job.seat.drink, this.t) : null;
  }

  /** What he has in his hand: a fresh one on the way out, the empty on the way back. */
  get carrying(): { drink: Drink; level: number } | null {
    if (!this.job) return null;
    const drink = this.job.seat.drink;
    if (this.state === 'carrying' || this.state === 'handing') return { drink, level: 1 };
    return this.state === 'returning' ? { drink, level: 0 } : null;
  }

  update(dt: number): void {
    const job = this.job;
    switch (this.state) {
      case 'idle':
        this.job = this.orders.shift() ?? null;
        if (this.job) {
          this.path = [STATION[this.job.seat.drink]];
          this.state = 'fetching';
        }
        break;
      case 'fetching':
        if (!this.walk(dt, BRISK)) break;
        this.face = 'front';
        this.state = 'pouring';
        this.t = 0;
        break;
      case 'pouring':
        this.t += dt;
        if (this.pouring) break;
        this.path = job!.served && job!.seat.toHere ? [...COUNTER_END, ...job!.seat.toHere] : [{ x: job!.x, z: PUMP.z }];
        this.state = 'carrying';
        break;
      case 'carrying':
        if (!this.walk(dt, BRISK)) break;
        this.face = this.z < 3.3 ? 'front' : job!.x < this.x ? -1 : 1;
        this.state = 'handing';
        this.t = 0;
        break;
      case 'handing':
        if ((this.t += dt) < HAND_OVER) break;
        this.path = this.z < 3.3 ? [PUMP] : [...[...COUNTER_END, ...job!.seat.toHere!].reverse().slice(1), PUMP];
        job!.take();
        this.state = 'returning';
        break;
      case 'returning':
        if (!this.walk(dt, BRISK)) break;
        this.face = 'front';
        this.state = 'idle';
        this.job = null;
        break;
    }
  }
}

export class BarLife {
  readonly drinkers: Drinker[];
  readonly barman = new Barman();

  constructor(seats: readonly Seat[]) {
    const rng = mulberry32(11);
    this.drinkers = seats.map((s, i) => new Drinker(s, i, rng));
  }

  update(dt: number, busy = false): void {
    // Small steps, so a long frame can't skip a sip.
    for (let left = dt; left > 0; left -= 0.1) {
      const h = Math.min(0.1, left);
      for (const d of this.drinkers) if (d.update(h, busy)) this.barman.orders.push(d);
      this.barman.update(h);
    }
  }
}
