import type { Camera } from '../engine/camera';
import { ellipse, line, poly, text, type Pt } from '../engine/draw';
import { makeLayer, type Layer } from '../engine/layer';
import { clamp, lerp } from '../engine/math';
import { VIEW_H, VIEW_W } from '../engine/view';
import { COURT } from '../game/court';
import { board } from '../game/honours';
import { BarLife, COFFEE, PUMP, WINE, type Drink, type Facing, type Seat } from './barLife';
import { MEMBERS, lookFor, type Look } from './looks';
import { BENCH_X, NextBooking } from './nextBooking';
import { BALL_R, LEDGE, POCKETS, POOL, SLOT, PoolGame } from './pool';
import { RACQUETS } from './racquet';
import { Crowd, pose, realCrowd } from './figure';
import { crowdFigure, crowdSkeleton, intoBody, onScreen, world, tallness, type Pose, type Shape } from './figure/crowd';
import { blinkAt } from './figure/motion';
import type { V3 } from './figure/field';
import type { Figure } from './figure/renderer';
import { SWING_TIMELINE, drawRig } from './rig';

/**
 * The club around the court: a bar with a view of the street on the left,
 * Court 2 (with its own rally) and a gallery on the right, and members about
 * the place who look up when a point is won. Purely cosmetic.
 *
 * Everything is placed in world metres and drawn before the court, so its
 * front wall and floor hide whatever is behind them; the side walls are glass. It's all kept darker than the
 * court so the ball and players stay the brightest things on screen.
 */

/** The hall's far wall. The court's front wall hides where it would pass through. */
const WALL_Z = 2.4;
const CEILING = COURT.ceiling;
/** Window panes over the bar. */
const PANES = Array.from({ length: 6 }, (_, i) => ({ x0: -12 + i * 1.75, x1: -10.4 + i * 1.75 }));
const PANE_Y0 = 2.2;
const PANE_Y1 = 5.2;
/** From up here the real street would be all tarmac, so the view is a painted flat just outside, at this scale. */
const STREET_SCALE = 0.17;
/** Court 2, seen through its glass back wall. */
const C2 = { x0: 8.3, x1: 14.7, h: 2.5, z0: WALL_Z - COURT.length } as const;
const C2_FRAME = '#8f999f';
/** Seconds between hits on Court 2. */
const C2_BEAT = 1.35;
const GALLERY_Y = 2.6;
/** The bar's paint: seafoam, kept dim. */
const GREEN = { front: '#447469', side: '#335a52', skyline: '#375f58', foot: '#2a4442' } as const;
const TIMBER = '#46301f';
/** Lampshades over the bar: where, how high, and the colour. */
const LAMPS = [
  { x: -7.6, y: 2.3, shade: '#3f7d7c', rim: '#5c9c98' },
  { x: -5, y: 2.46, shade: '#c08a2c', rim: '#e0ae52' },
  { x: -2.7, y: 2.3, shade: '#3f7d7c', rim: '#5c9c98' },
] as const;
const STOOLS = [-6.35, -5.05, -4.05, -2.75];
/** Rooftops painted along the front of the bar: width and height of each (m), over and over. */
const ROOFS: readonly [number, number][] = [[0.3, 0.42], [0.16, 0.62], [0.34, 0.36], [0.22, 0.52], [0.12, 0.78], [0.4, 0.44], [0.26, 0.58], [0.3, 0.32]];
/** Seconds the club takes to settle down after a point. */
const CHEER_TIME = 2.6;
/** Bus timetable: one every so many seconds, at this speed (m/s). */
const BUS_EVERY = 26;
const BUS_SPEED = 7;
/** A passer-by's visit to the glass, there and back, in metres' worth of walking. */
const VISIT = 28;

/** What someone does when a point is won. */
export type Reaction = 'pump' | 'cheer' | 'wave' | 'clap' | 'despair' | 'slump' | 'nothing';

/** What a face shows. */
type Mood = 'calm' | 'smile' | 'joy' | 'shock' | 'glum';

/** How likely each reaction is (they add up to 1): their player won it, their player lost it, or they don't mind who wins. */
const REACTIONS: Record<'won' | 'lost' | 'neutral', [Reaction, number][]> = {
  won: [['pump', 0.3], ['cheer', 0.25], ['wave', 0.22], ['clap', 0.15], ['nothing', 0.08]],
  lost: [['nothing', 0.5], ['despair', 0.25], ['slump', 0.2], ['clap', 0.05]],
  neutral: [['nothing', 0.45], ['clap', 0.45], ['cheer', 0.1]],
};

/** Someone's reaction to a point: `fan` is who they support, `roll` (0..1) their mood this time. */
export function reactionTo(winner: 0 | 1, fan: 0 | 1 | undefined, roll: number): Reaction {
  let left = roll;
  for (const [r, p] of REACTIONS[fan === undefined ? 'neutral' : fan === winner ? 'won' : 'lost']) if ((left -= p) < 0) return r;
  return 'nothing';
}

interface Person {
  x: number;
  z: number;
  /** Floor height under them (the gallery is upstairs). */
  y?: number;
  /** Which way they face: at us, away, or side-on to the left or right. */
  face: Facing;
  sit?: boolean;
  shirt: string;
  legs?: string;
  hair?: string;
  /** How they wear it (short if left out). */
  cut?: 'long' | 'parted' | 'receding';
  skin?: string;
  /** Overall size (juniors are smaller). */
  size?: number;
  /** Who they support: 0 = the near side of the scoreboard (you), 1 = the other; nobody if left out. */
  fan?: 0 | 1;
  /** Offsets their timing, so nobody moves in step. */
  phase: number;
  /** Here for the pool. */
  pool?: boolean;
  /** What sort of build, if realistic. */
  shape?: Shape;
  /** Someone in particular, whose look this is. */
  look?: Look;
}

/** What someone at the bar is up to, beyond standing about. */
interface Doing {
  /** Walk cycle phase, if they're walking. */
  stride?: number;
  /** In their hand; `sip` 0..1 as it goes up to their mouth. */
  drink?: { drink: Drink; level: number; sip: number };
  /** Pouring: the near arm is on the tap or the bottle, drawn with it. */
  pouring?: boolean;
  /** Knocking on the glass: seconds in. */
  knock?: number;
  /** Looking at their watch, 0..1. */
  watch?: number;
  /** A pool cue in their right hand, stood on the floor or carried; `chalk`: they're chalking the tip. */
  cue?: boolean;
  chalk?: boolean;
  /** Putting a coin in the pool table (see `PoolGame.paying`). */
  paying?: { reach: number; push: number; coin: boolean };
  /** Hand up for the barman. */
  hail?: boolean;
  /** Sitting at a table: leave the near arm and the drink for the caller to draw, on top of it. */
  atTable?: boolean;
}

/** What's in someone's hands: drawn before them, and after. */
interface InHand { under?: () => void; over?: () => void }

/** How long a pool cue is (m), and how thick a pint is where it's held. */
const CUE = 1.45;
const PINT_R = 0.05;
const v3 = {
  add: (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  sub: (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  unit: (a: V3): V3 => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  mix: (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)],
};
/** A colour in the bar's light: `k` of itself. */
const dim = (hex: string, k: number): string => `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).join(',')})`;

const SKIN = ['#b98f72', '#8a6048', '#c49a7c', '#6b4a38'];

const BAR_STAFF: Person = { x: -5.9, z: 2.95, face: 'front', shirt: '#8b8f9c', hair: '#2a1d18', skin: SKIN[1], phase: 0.4, shape: 'average' };
/** At the bar with nothing on the go. */
const LEANER: Person = { x: -7.2, z: 4.3, face: 'back', shirt: '#7c4a3a', hair: '#574334', skin: SKIN[0], fan: 0, phase: 2.1, shape: 'older' };
/** The table on the bar side. */
/** Tub chairs, in the club's colours: outside, inside, seat and the piping round the top. */
const TUB = {
  teal: { out: '#3a6466', inn: '#2b4c50', seat: '#477578', rim: '#568689' },
  mustard: { out: '#7e5e24', inn: '#59421b', seat: '#8d6b2d', rim: '#a07d3b' },
  slate: { out: '#44566a', inn: '#313f50', seat: '#50657b', rim: '#64798f' },
} as const;
type Tub = keyof typeof TUB;
/** Two nobody's in, by the glass, clear of the ways to the court. `turn`: which way they face (0 = right, towards us is +). */
const EMPTY: { x: number; z: number; turn: number; tub: Tub }[] = [
  { x: 8.55, z: 4.42, turn: Math.PI * 0.86, tub: 'slate' },
  { x: 7.65, z: 4.5, turn: Math.PI * 0.72, tub: 'mustard' },
];
const TABLES: { x: number; z: number }[] = [{ x: -3.75, z: 6 }];
/** Everyone sitting down with a drink, and one standing at the bar. */
const DRINKERS: (Person & Seat)[] = [
  { x: -3.4, z: 4.3, face: -1, shirt: '#3f6b62', hair: '#1f1a1a', skin: SKIN[3], drink: 'stout', fan: 1, phase: 5.3, shape: 'lanky' },
  {
    x: -4.6, z: 6, face: 1, sit: true, shirt: '#8a6a3a', hair: '#6d6a68', cut: 'receding', skin: SKIN[2], drink: 'stout', fan: 0, phase: 1.2, shape: 'paunch',
    toBar: [{ x: -4.2, z: 5.55 }, { x: -4.8, z: 5.1 }, { x: -5.5, z: 4.4 }],
    toHere: [{ x: -1.85, z: 5 }, { x: -4.2, z: 5.2 }, { x: -4.2, z: 5.55 }],
  },
  {
    x: -2.9, z: 6, face: -1, sit: true, shirt: '#5a4a80', hair: '#4a2c1c', cut: 'long', skin: SKIN[0], drink: 'red', fan: 1, phase: 3.9, shape: 'curvy',
    toBar: [{ x: -3.3, z: 5.55 }, { x: -3.3, z: 4.9 }, { x: -4.6, z: 4.75 }, { x: -4.6, z: 4.4 }],
    toHere: [{ x: -2.6, z: 5.2 }, { x: -3.3, z: 5.55 }],
  },
];
/** The couples who play pool, two by two (`pool.ts` says who's on, and moves them). */
const POOL_PLAYERS: Person[] = [
  { x: 0, z: 0, face: 'front', shirt: '#35597f', hair: '#231a17', skin: SKIN[3], fan: 0, phase: 6.6, shape: 'slim' },
  { x: 0, z: 0, face: 'front', shirt: '#8a4350', hair: '#8c6a3c', cut: 'parted', skin: SKIN[2], fan: 1, phase: 0.3, shape: 'paunch' },
  { x: 0, z: 0, face: 'front', shirt: '#6d7a3c', hair: '#3a211a', cut: 'long', skin: SKIN[0], fan: 1, phase: 8.2, shape: 'curvy' },
  { x: 0, z: 0, face: 'front', shirt: '#8f8a80', hair: '#19151a', skin: SKIN[1], fan: 0, phase: 9.4, shape: 'sporty' },
  { x: 0, z: 0, face: 'front', shirt: '#a0673a', hair: '#8b8884', cut: 'receding', skin: SKIN[2], fan: 0, phase: 10.6, shape: 'older' },
  { x: 0, z: 0, face: 'front', shirt: '#4d4a7a', hair: '#5b3a22', skin: SKIN[0], fan: 1, phase: 11.5, shape: 'lanky' },
];
const GALLERY: Person[] = [
  { x: 8.6, z: 1.9, face: 'front', shirt: '#6f7f4a', hair: '#30231c', skin: SKIN[0], fan: 0, phase: 0.2, shape: 'stout' },
  { x: 9.3, z: 1.9, face: 'front', shirt: '#8a4a3a', hair: '#7a7774', cut: 'receding', skin: SKIN[2], fan: 0, phase: 1.7, shape: 'older' },
  { x: 10.9, z: 1.9, face: 'front', shirt: '#41689a', hair: '#1c1716', cut: 'parted', skin: SKIN[1], fan: 1, phase: 2.6, shape: 'sporty' },
  { x: 11.6, z: 1.9, face: 'front', shirt: '#8b8468', hair: '#8c6a3c', cut: 'long', skin: SKIN[0], size: 0.85, fan: 1, phase: 3.3, shape: 'petite' },
  { x: 13.2, z: 1.9, face: 'front', shirt: '#6a4a7c', hair: '#241b18', skin: SKIN[3], phase: 4.4, shape: 'slim' },
];
/** Up in the gallery, unless they're on court. */
const ALEX: Person = { x: 10.1, z: 1.9, face: 'front', shirt: '#c3c8cd', legs: '#17181d', hair: '#2b1d16', skin: '#c49a7c', fan: 0, phase: 7.3, shape: 'sporty', look: lookFor('ALEX', 1) };
/** Next on court, waiting on the bench (`nextBooking.ts` moves them). */
const BENCH: Person[] = [
  { x: BENCH_X, z: 5.2, face: -1, sit: true, shirt: '#94803c', hair: '#2a1d18', skin: SKIN[3], fan: 0, phase: 2.9, shape: 'stout' },
  { x: BENCH_X, z: 6.7, face: -1, sit: true, shirt: '#3a7a70', hair: '#59402c', cut: 'parted', skin: SKIN[0], fan: 1, phase: 5.8, shape: 'lanky' },
];
const JUNIOR: Person = { x: 8.5, z: 8.4, face: -1, shirt: '#8c4058', legs: '#20242f', hair: '#4a2c1c', cut: 'long', skin: SKIN[2], size: 0.8, fan: 0, phase: 1.1, shape: 'child' };

/** 0..1..0 over the middle of each `every` seconds: a sip, a wave. */
function nowAndThen(time: number, phase: number, every: number, lasts: number): number {
  const t = (time + phase * 2.7) % every;
  return t < lasts ? Math.sin((t / lasts) * Math.PI) ** 0.6 : 0;
}

/** Repeatable 0..1 noise for an integer. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
}

export class Clubhouse {
  private layer: Layer | null | undefined;
  private painted = false;
  /** Names of whoever's playing: they can't be watching too. */
  onCourt: readonly string[] = [];
  private time = 0;
  /** Minutes past midnight when we walked in. */
  private readonly opened = new Date().getHours() * 60 + new Date().getMinutes();
  private cheerLeft = 0;
  /** Who won the last point, and how many there have been (each gets fresh reactions). */
  private winner: 0 | 1 = 0;
  private points = 0;
  private bar = new BarLife(DRINKERS);
  private pool = new PoolGame();
  /** Everyone, as realistic bodies. */
  private crowd: Crowd | null = null;
  /** The two who have the court after you. */
  readonly booking = new NextBooking();

  constructor(private readonly cam: Camera) {}

  update(dt: number): void {
    this.time += dt;
    this.cheerLeft = Math.max(0, this.cheerLeft - dt);
    this.bar.update(dt, this.cheering);
    this.bar.barman.orders.push(...this.pool.update(dt, this.cheering));
    this.booking.update(dt);
  }

  /** A point was won, and the club takes it in its own ways. `winner`: 0 = the player at home here (you), 1 = the other. */
  cheer(winner: 0 | 1 = 0): void {
    this.cheerLeft = CHEER_TIME;
    this.winner = winner;
    this.points++;
  }

  /** This person's reaction now, and how far into it they are (0..1..0): each starts and stops in their own time. */
  private reacting(p: Person): { how: Reaction; k: number } {
    if (!this.cheering) return { how: 'nothing', k: 0 };
    const n = this.points * 17.3 + p.phase * 91.7;
    const start = hash(n + 1) * 0.6;
    const lasts = 0.9 + hash(n + 2) * 1.1;
    const t = CHEER_TIME - this.cheerLeft - start;
    return { how: reactionTo(this.winner, p.fan, hash(n)), k: clamp(Math.min(t * 6, (lasts - t) * 4), 0, 1) };
  }

  get cheering(): boolean {
    return this.cheerLeft > 0;
  }

  /** Draw before the court. */
  draw(ctx: CanvasRenderingContext2D): void {
    if (this.layer === undefined) this.layer = makeLayer();
    if (this.layer) {
      if (!this.painted) this.paintBuilding(this.layer.ctx);
      this.painted = true;
      ctx.drawImage(this.layer.canvas as CanvasImageSource, 0, 0, VIEW_W, VIEW_H);
    } else this.paintBuilding(ctx);

    if (realCrowd()) (this.crowd ??= new Crowd()).begin(ctx, this.cam, this.time);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Furthest first.
    this.street(ctx);
    this.curtains(ctx);
    this.clock(ctx);
    this.courtTwo(ctx);
    for (const p of GALLERY) this.person(ctx, p);
    if (!this.onCourt.includes('ALEX')) this.person(ctx, ALEX);
    this.galleryRail(ctx);
    const { barman } = this.bar;
    const behindBar = barman.z < 3.3;
    if (behindBar) this.barman(ctx);
    this.barCounter(ctx);
    this.stools(ctx);
    this.chalkboard(ctx);
    this.barLamps(ctx);
    this.person(ctx, LEANER);
    this.barSide(ctx, behindBar);
    for (const { x, z, turn, tub } of EMPTY) {
      this.chairFar(ctx, x, z, turn, tub);
      this.chairNear(ctx, x, z, turn, tub);
    }
    this.bench(ctx);
    BENCH.forEach((b, i) => {
      const { x, z, seated, walking, dist } = this.booking.people[i];
      const knock = i === 0 ? this.booking.knocking : null;
      // The other one keeps looking at their watch.
      const watch = i === 1 && !seated && !walking ? nowAndThen(this.time, b.phase, 9, 1.8) : 0;
      this.person(ctx, { ...b, x, z, sit: seated }, { stride: walking ? dist * 4.4 : undefined, knock: knock ?? undefined, watch });
    });
    this.person(ctx, JUNIOR);
    this.plant(ctx, 9.1, 9.3);
    this.dog(ctx);
    this.wallEdges(ctx);
    ctx.restore();
  }

  private P(x: number, y: number, z: number): Pt {
    return this.cam.project(x, y, z);
  }

  /** An upright rectangle facing us. */
  private panel(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, z: number, fill: string | CanvasGradient): void {
    poly(ctx, [this.P(x0, y0, z), this.P(x1, y0, z), this.P(x1, y1, z), this.P(x0, y1, z)], fill);
  }

  /** A box: its front, its top and whichever side faces the middle of the view. */
  private box(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, zFar: number, zNear: number, front: string, top: string, side: string): void {
    const x = (x0 + x1) / 2 < this.cam.pos.x ? x1 : x0;
    poly(ctx, [this.P(x, y0, zFar), this.P(x, y0, zNear), this.P(x, y1, zNear), this.P(x, y1, zFar)], side);
    poly(ctx, [this.P(x0, y1, zFar), this.P(x1, y1, zFar), this.P(x1, y1, zNear), this.P(x0, y1, zNear)], top);
    this.panel(ctx, x0, x1, y0, y1, zNear, front);
  }

  /** A rectangle in the view outside: metres along the street from its middle, and up from the road. */
  private outside(ctx: CanvasRenderingContext2D, x0: number, x1: number, y0: number, y1: number, fill: string): void {
    poly(ctx, [this.out(x0, y0), this.out(x1, y0), this.out(x1, y1), this.out(x0, y1)], fill);
  }

  private out(x: number, y: number): Pt {
    return this.P(-6.5 + x * STREET_SCALE, PANE_Y0 - 0.05 + y * STREET_SCALE, WALL_Z);
  }

  private glow(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, r: number): void {
    const c = this.cam.project(x, y, z);
    for (let i = 1; i <= 5; i++) ellipse(ctx, c.x, c.y, (r * c.scale * i) / 5, (r * c.scale * i) / 5, 'rgba(255,190,110,0.045)');
  }

  // --- The building: never moves, painted once ---------------------------

  private paintBuilding(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#161a28';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Far wall, with a darker dado, and the ceiling line.
    this.panel(ctx, -40, 46, 0, CEILING, WALL_Z, '#2f3945');
    this.panel(ctx, -40, 46, 0, 1.1, WALL_Z, '#28313d');
    this.bricks(ctx, -2.3, 0.2);
    this.bricks(ctx, 6.2, 8.2);
    this.panel(ctx, -40, 46, CEILING - 0.12, CEILING, WALL_Z, '#3a3f56');

    // Carpet, running out past the camera's edge.
    poly(ctx, [this.P(-40, 0, WALL_Z), this.P(46, 0, WALL_Z), this.P(46, 0, 11), this.P(-40, 0, 11)], '#262b35');
    for (let x = -30; x <= 36; x += 1.5) line(ctx, this.P(x, 0, WALL_Z), this.P(x, 0, 11), 'rgba(255,255,255,0.025)', 1);
    for (let z = 3; z <= 10.5; z += 1.5) line(ctx, this.P(-40, 0, z), this.P(46, 0, z), 'rgba(255,255,255,0.025)', 1);

    // A strip of blue along the glass on each side.
    for (const [x0, x1] of [[-0.95, -0.05], [COURT.width + 0.05, COURT.width + 0.95]]) poly(ctx, [this.P(x0, 0, WALL_Z), this.P(x1, 0, WALL_Z), this.P(x1, 0, 11), this.P(x0, 0, 11)], '#25384e');

    this.paintView(ctx);
    this.paintTimber(ctx);
    this.paintBar(ctx);
    this.paintHonours(ctx);
    this.paintOldBoards(ctx);
    this.paintCourtTwo(ctx);
  }

  /** Painted brick, just enough to catch the light. */
  private bricks(ctx: CanvasRenderingContext2D, x0: number, x1: number): void {
    const [w, h] = [0.3, 0.13];
    for (let row = 0; row * h < CEILING; row++) {
      const y = row * h;
      line(ctx, this.P(x0, y, WALL_Z), this.P(x1, y, WALL_Z), 'rgba(12,16,24,0.16)', 1);
      for (let x = x0 + (row % 2 ? w / 2 : w); x < x1; x += w) {
        line(ctx, this.P(x, y, WALL_Z), this.P(x, y + h, WALL_Z), 'rgba(12,16,24,0.12)', 1);
        if (hash(row * 31 + Math.round(x * 9)) > 0.8) this.panel(ctx, x, Math.min(x + w, x1), y, y + h, WALL_Z, 'rgba(255,255,255,0.03)');
      }
    }
  }

  /** The roof's dark beams: a post by the window with a brace, and a rafter over the bar. */
  private paintTimber(ctx: CanvasRenderingContext2D): void {
    const z = WALL_Z + 0.04;
    this.panel(ctx, -20, -1.6, PANE_Y1 + 0.2, PANE_Y1 + 0.42, z, TIMBER);
    poly(ctx, [this.P(-1.55, 4.75, z), this.P(-1.55, 4.5, z), this.P(-0.1, 5.6, z), this.P(-0.1, 5.85, z)], '#3b281a');
    this.panel(ctx, -1.72, -1.54, 0, CEILING, z, TIMBER);
    this.panel(ctx, -1.72, -1.69, 0, CEILING, z, '#5b4029');
  }

  /** Champions of long ago, too high up to read. */
  private paintOldBoards(ctx: CanvasRenderingContext2D): void {
    const z = WALL_Z + 0.05;
    for (const [x0, y0, y1, n] of [[-1.42, 4.05, 4.72, 1], [-0.74, 4.05, 4.95, 2]]) {
      const x1 = x0 + 0.6;
      this.panel(ctx, x0 - 0.03, x1 + 0.03, y0 - 0.03, y1 + 0.03, z, '#6b4630');
      this.panel(ctx, x0, x1, y0, y1, z, '#42261b');
      this.panel(ctx, x0 + 0.14, x1 - 0.14, y1 - 0.11, y1 - 0.07, z, '#a98a48');
      for (let i = 0, y = y1 - 0.18; y > y0 + 0.04; y -= 0.065, i++) {
        for (const c of [0, 1]) this.panel(ctx, x0 + 0.05 + c * 0.28, x0 + 0.17 + c * 0.28 + hash(i + c * 30 + n * 70) * 0.09, y - 0.022, y, z, '#7f683a');
      }
    }
  }

  private clipToPanes(ctx: CanvasRenderingContext2D): void {
    ctx.beginPath();
    for (const { x0, x1 } of PANES) {
      const c = [this.P(x0, PANE_Y0, WALL_Z), this.P(x1, PANE_Y0, WALL_Z), this.P(x1, PANE_Y1, WALL_Z), this.P(x0, PANE_Y1, WALL_Z)];
      ctx.moveTo(c[0].x, c[0].y);
      for (const p of c.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.closePath();
    }
    ctx.clip();
  }

  /** Dusk over the rooftops, through the windows. */
  private paintView(ctx: CanvasRenderingContext2D): void {
    this.panel(ctx, PANES[0].x0 - 0.15, PANES[PANES.length - 1].x1 + 0.15, PANE_Y0 - 0.15, PANE_Y1 + 0.15, WALL_Z, '#44536a');
    ctx.save();
    this.clipToPanes(ctx);
    const sky = ctx.createLinearGradient(0, this.P(0, PANE_Y1, WALL_Z).y, 0, this.P(0, 3.3, WALL_Z).y);
    sky.addColorStop(0, '#27305a');
    sky.addColorStop(0.6, '#6a4d74');
    sky.addColorStop(1, '#a8645a');
    this.panel(ctx, -14, 0, 0, CEILING, WALL_Z, sky);
    // A terrace across the road, some of its lights on.
    let x = -34;
    for (let i = 0; x < 34; i++) {
      const w = 4.5 + hash(i) * 3;
      const h = 6.5 + hash(i + 40) * 3;
      poly(ctx, [this.out(x, 0), this.out(x, h), this.out(x + w / 2, h + 1.6), this.out(x + w, h), this.out(x + w, 0)], i % 2 ? '#262640' : '#2b2a45');
      for (let j = 0; j < 6; j++) {
        if (hash(i * 7 + j) < 0.4) continue;
        const wx = x + 0.8 + (j % 2) * (w - 2.6);
        const wy = 2.2 + Math.floor(j / 2) * 2.2;
        if (wy + 1.2 < h) this.outside(ctx, wx, wx + 1, wy, wy + 1.2, hash(i * 13 + j) > 0.5 ? '#c79a58' : '#8f7150');
      }
      x += w;
    }
    this.outside(ctx, -40, 40, 0, 1.2, '#1d1e30');
    ctx.restore();
  }

  private paintBar(ctx: CanvasRenderingContext2D): void {
    // Back shelves with bottles.
    this.panel(ctx, -9.6, -2.2, 0.9, 2.02, WALL_Z + 0.05, '#3a2a26');
    const colors = ['#5f7f5a', '#9a7038', '#7d4038', '#8c93a0', '#46617c'];
    for (const [row, y] of [1.0, 1.52].entries()) {
      this.panel(ctx, -9.5, -2.3, y - 0.05, y, WALL_Z + 0.1, '#6a4a34');
      for (let i = 0; i < 38; i++) {
        const n = i + row * 50;
        if (hash(n) < 0.18) continue;
        const x = -9.4 + i * 0.185;
        const h = 0.28 + hash(n + 9) * 0.16;
        this.panel(ctx, x, x + 0.09, y, y + h, WALL_Z + 0.12, colors[Math.floor(hash(n + 3) * colors.length)]);
      }
    }
  }

  /** The honours board, on the wall at the end of the bar: gold names, yours the brightest. */
  private paintHonours(ctx: CanvasRenderingContext2D): void {
    const [x0, x1, y0, y1] = [-1.5, -0.2, 1.35, 3.3];
    this.panel(ctx, x0 - 0.06, x1 + 0.06, y0 - 0.06, y1 + 0.06, WALL_Z + 0.02, '#7a5236');
    this.panel(ctx, x0, x1, y0, y1, WALL_Z + 0.02, '#3a2219');
    const t = this.cam.project((x0 + x1) / 2, y1 - 0.19, WALL_Z + 0.02);
    text(ctx, 'HONOURS', t.x, t.y, { size: 0.2 * t.scale, color: '#d9b457' });
    board().forEach((l, i) => {
      const y = y1 - 0.5 - i * 0.3;
      // Too small to read from the court: a line of gold for the title, and one for the name.
      this.panel(ctx, x0 + 0.12, x0 + 0.12 + 0.03 * l.honour.title.length, y, y + 0.04, WALL_Z + 0.02, '#7d6538');
      this.panel(ctx, x0 + 0.12, x0 + 0.2 + 0.045 * l.name.length, y - 0.13, y - 0.05, WALL_Z + 0.02, l.yours ? '#ffe28a' : '#b8954a');
      if (l.figure) this.panel(ctx, x1 - 0.34, x1 - 0.12, y - 0.13, y - 0.05, WALL_Z + 0.02, l.yours ? '#ffe28a' : '#b8954a');
    });
  }

  private paintCourtTwo(ctx: CanvasRenderingContext2D): void {
    const { x0, x1, h, z0 } = C2;
    this.panel(ctx, x0 - 0.15, x1 + 0.15, 0, h + 0.15, WALL_Z, C2_FRAME);
    ctx.save();
    this.clipToCourtTwo(ctx);
    this.panel(ctx, x0, x1, 0, h, WALL_Z, '#8d8b88');
    poly(ctx, [this.P(x1, 0, z0), this.P(x1, 0, WALL_Z), this.P(x1, 6, WALL_Z), this.P(x1, 6, z0)], '#7d7c7b');
    const sideLine = (d: number): Pt[] => [this.P(x1, COURT.frontOut + d, z0), this.P(x1, COURT.backOut + d, WALL_Z)];
    poly(ctx, [...sideLine(0.03), ...sideLine(-0.03).reverse()], '#8a3038');
    this.panel(ctx, x0, x1, 0, 6, z0, '#939190');
    this.panel(ctx, x0, x1, 0, COURT.tin, z0, '#6b332f');
    for (const y of [COURT.tin, COURT.serviceLine, COURT.frontOut]) this.panel(ctx, x0, x1, y - 0.03, y + 0.03, z0, '#8a3038');
    poly(ctx, [this.P(x0, 0, z0), this.P(x1, 0, z0), this.P(x1, 0, WALL_Z), this.P(x0, 0, WALL_Z)], '#85745c');
    const short = z0 + COURT.shortLineZ;
    line(ctx, this.P(x0, 0, short), this.P(x1, 0, short), '#8a3038', 1.5);
    line(ctx, this.P((x0 + x1) / 2, 0, short), this.P((x0 + x1) / 2, 0, WALL_Z), '#8a3038', 1.5);
    ctx.restore();

    // The gallery: a slot in the wall above, lit from behind.
    this.panel(ctx, 6.8, 16, GALLERY_Y, 5, WALL_Z, '#1d2030');
    this.panel(ctx, 6.8, 16, 4.85, 5, WALL_Z, '#6e5a44');
  }

  private clipToCourtTwo(ctx: CanvasRenderingContext2D): void {
    const c = [this.P(C2.x0, 0, WALL_Z), this.P(C2.x1, 0, WALL_Z), this.P(C2.x1, C2.h, WALL_Z), this.P(C2.x0, C2.h, WALL_Z)];
    ctx.beginPath();
    ctx.moveTo(c[0].x, c[0].y);
    for (const p of c.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.clip();
  }

  private plant(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const s = this.P(x, 0, z);
    const k = this.cam.project(x, 0, z).scale;
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.3;
      const len = (0.75 + hash(i) * 0.35) * k;
      const tip = { x: s.x + Math.cos(a) * len, y: s.y - 0.45 * k + Math.sin(a) * len };
      const mid = { x: (s.x + tip.x) / 2, y: (s.y - 0.45 * k + tip.y) / 2 };
      const n = { x: -Math.sin(a) * 0.07 * k, y: Math.cos(a) * 0.07 * k };
      poly(ctx, [{ x: s.x, y: s.y - 0.4 * k }, { x: mid.x + n.x, y: mid.y + n.y }, tip, { x: mid.x - n.x, y: mid.y - n.y }], i % 2 ? '#2f5146' : '#3a6250');
    }
    poly(ctx, [{ x: s.x - 0.22 * k, y: s.y - 0.45 * k }, { x: s.x + 0.22 * k, y: s.y - 0.45 * k }, { x: s.x + 0.16 * k, y: s.y }, { x: s.x - 0.16 * k, y: s.y }], '#7a5140');
  }

  // --- Everything that moves, and whatever stands in front of it ----------

  /** A bus every so often, cars in between, going by outside. */
  private street(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    this.clipToPanes(ctx);
    for (const [i, start] of [0, 9.5, 15].entries()) {
      const t = (this.time + 3 + BUS_EVERY - start) % BUS_EVERY;
      const x = i === 1 ? 36 - t * 10 : -44 + t * (i === 0 ? BUS_SPEED : 10);
      if (x < -45 || x > 36) continue;
      if (i === 0) {
        this.outside(ctx, x, x + 10, 0.4, 4.4, '#8e2f33');
        for (const y of [1.6, 3.1]) for (let k = 0; k < 6; k++) this.outside(ctx, x + 0.4 + k * 1.58, x + 1.75 + k * 1.58, y, y + 0.9, '#d2b37a');
      } else {
        const body = i === 1 ? '#56698c' : '#7c7f8c';
        this.outside(ctx, x, x + 4.2, 0.5, 1.2, body);
        poly(ctx, [this.out(x + 0.7, 1.2), this.out(x + 1.2, 1.9), this.out(x + 3, 1.9), this.out(x + 3.6, 1.2)], body);
      }
      for (const w of i === 0 ? [1.8, 8] : [0.9, 3.3]) {
        const c = this.out(x + w, 0.55);
        const k = 0.42 * STREET_SCALE * this.cam.project(-6.5, PANE_Y0, WALL_Z).scale;
        ellipse(ctx, c.x, c.y, k, k, '#12131c');
      }
    }
    ctx.restore();
  }

  private barLamps(ctx: CanvasRenderingContext2D): void {
    for (const { x, y, shade, rim } of LAMPS) {
      const c = this.cam.project(x, y, 3.8);
      const s = c.scale;
      line(ctx, this.P(x, CEILING, 3.8), this.P(x, y + 0.2, 3.8), '#161a28', 1.5);
      this.glow(ctx, x, y, 3.8, 0.9);
      ellipse(ctx, c.x, c.y - 0.2 * s, 0.2 * s, 0.03 * s, shade);
      poly(ctx, [{ x: c.x - 0.2 * s, y: c.y - 0.2 * s }, { x: c.x + 0.2 * s, y: c.y - 0.2 * s }, { x: c.x + 0.2 * s, y: c.y }, { x: c.x - 0.2 * s, y: c.y }], shade);
      ellipse(ctx, c.x, c.y, 0.2 * s, 0.045 * s, rim);
      ellipse(ctx, c.x, c.y, 0.15 * s, 0.03 * s, '#f0d596');
    }
  }

  /** Hung over the bar, between the lamps. */
  private chalkboard(ctx: CanvasRenderingContext2D): void {
    const [x0, x1, y0, y1, z] = [-4.6, -3.35, 2.25, 2.85, 3.5];
    for (const x of [x0 + 0.1, x1 - 0.1]) line(ctx, this.P(x, CEILING, z), this.P(x, y1, z), '#161a28', 1);
    this.panel(ctx, x0 - 0.03, x1 + 0.03, y0 - 0.03, y1 + 0.03, z, '#5b4029');
    this.panel(ctx, x0, x1, y0, y1, z, '#1b2023');
    const row = (str: string, up: number, size: number, color: string) => {
      const c = this.cam.project((x0 + x1) / 2, y0 + up, z);
      text(ctx, str, c.x, c.y, { size: size * c.scale, color, weight: '600' });
    };
    row('OPEN TILL LATE', 0.46, 0.13, '#c9cdc6');
    row('Lets: free', 0.28, 0.13, '#a9b8ae');
    row('Strokes: ask nicely', 0.12, 0.115, '#a9b8ae');
  }

  private stools(ctx: CanvasRenderingContext2D): void {
    for (const x of STOOLS) {
      const c = this.cam.project(x, 0, 4.1);
      const s = c.scale;
      const at = (dx: number, y: number): Pt => ({ x: c.x + dx * s, y: c.y - y * s });
      for (const d of [-1, 1]) {
        line(ctx, at(d * 0.08, 0.7), at(d * 0.19, 0), '#7f8a94', 0.026 * s);
        line(ctx, at(d * 0.04, 0.7), at(d * 0.08, 0.05), '#5c6670', 0.022 * s);
      }
      line(ctx, at(-0.15, 0.26), at(0.15, 0.26), '#939ea8', 0.024 * s);
      ellipse(ctx, c.x, c.y - 0.71 * s, 0.17 * s, 0.05 * s, '#8b96a0');
      ellipse(ctx, c.x, c.y - 0.75 * s, 0.17 * s, 0.055 * s, '#20222a');
    }
  }

  /** Where hit number `n` on Court 2 is played from: one player each side, clear of our own court's wall. */
  private c2Spot(n: number): { x: number; z: number } {
    return {
      x: C2.x0 + (n % 2 ? 3.9 : 1.7) + hash(n) * 1.3,
      z: lerp(WALL_Z - 3.4, WALL_Z - 0.8, hash(n + 71)),
    };
  }

  private readonly c2Lives = [{}, {}];

  /** What each body we've posed has in its hands. */
  private readonly inHand = new WeakMap<Figure, InHand>();

  /** Put a realistic body in the picture, with what it's holding. `bare`: leave that out. */
  private body(ctx: CanvasRenderingContext2D, key: string, f: Figure, held: InHand = {}, bare = false): void {
    if (!this.crowd) return;
    this.inHand.set(f, held);
    // Bodies are drawn a few times a second and shown in between: hold things where the hands were then.
    const { f: seen, dx, dy } = this.crowd.shown(this.cam, key, f);
    const things = bare ? undefined : this.inHand.get(seen);
    const moved = (draw?: () => void) => {
      if (!draw) return;
      ctx.save();
      ctx.translate(dx, dy);
      draw();
      ctx.restore();
    };
    moved(things?.under);
    this.crowd.put(ctx, this.cam, key, f);
    moved(things?.over);
  }

  /** Fingers round something, `across` (screen, one unit long) from the palm to their tips. */
  private fingers(ctx: CanvasRenderingContext2D, at: Pt, along: Pt, across: Pt, s: number, skin: string, from: number, to: number): void {
    for (let i = 0; i < 4; i++) {
      const u = (i - 1.5) * 0.02 * s;
      const p = { x: at.x + along.x * u, y: at.y + along.y * u };
      const end = to - 0.006 * Math.abs(i - 1);
      line(ctx, { x: p.x + across.x * from * s, y: p.y + across.y * from * s }, { x: p.x + across.x * end * s, y: p.y + across.y * end * s }, dim(skin, i % 2 ? 0.8 : 0.7), 0.019 * s);
    }
  }

  /** A pool cue between two points in the world: dark butt, pale shaft, white ferrule and blue tip. */
  private cueStick(ctx: CanvasRenderingContext2D, butt: V3, tip: V3): void {
    const at = (k: number) => onScreen(this.cam, v3.mix(butt, tip, k));
    const [a, b, c, d, e] = [at(0), at(0.4), at(0.975), at(0.992), at(1)];
    line(ctx, a, b, '#4a2f22', 0.03 * a.scale);
    line(ctx, b, c, '#d0ae78', 0.02 * b.scale);
    line(ctx, c, d, '#e8e2d2', 0.016 * c.scale);
    line(ctx, d, e, '#4f86b8', 0.016 * c.scale);
  }

  /** Their right fist, closed round a cue. */
  private fist(ctx: CanvasRenderingContext2D, hand: V3, dir: V3, skin: string): void {
    const [p, q] = [onScreen(this.cam, hand), onScreen(this.cam, v3.add(hand, dir, 0.1))];
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const along = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
    this.fingers(ctx, p, along, { x: -along.y, y: along.x }, p.scale, skin, -0.024, 0.024);
  }

  /** The cue in their right hand (body space): stood on the floor, carried a little off it, or tipped in for chalking. */
  private cueInHand(q: Pose, how: 'stood' | 'carried' | 'chalk'): { butt: V3; tip: V3; dir: V3; grip: V3 } {
    const long = CUE / q.size;
    if (how === 'chalk') {
      // The tip in front of their chest, the butt on the floor out to their right.
      const tip: V3 = [0, Math.min(1.4, long * 0.93), -0.33];
      const butt: V3 = [Math.sqrt(long * long - tip[1] * tip[1]), 0, -0.33];
      const dir = v3.unit(v3.sub(tip, butt));
      return { butt, tip, dir, grip: v3.add(tip, dir, -0.36) };
    }
    const dir = v3.unit([0.03, 1, 0.05]);
    const grip: V3 = [0.33, 1.17, -0.26];
    const butt = v3.add(grip, dir, -(grip[1] - (how === 'carried' ? 0.1 : 0.01)) / dir[1]);
    return { butt, tip: v3.add(butt, dir, long), dir, grip };
  }

  private dress(p: Person) {
    return { shirt: p.shirt, legs: p.legs ?? '#1c2130', hair: p.hair ?? '#2a1d18', skin: p.skin ?? SKIN[0], cut: p.cut, phase: p.phase, look: p.look };
  }

  /** `person`, as a real body. */
  private realPerson(ctx: CanvasRenderingContext2D, p: Person, { stride, drink, hail, atTable, pouring, knock, watch = 0, cue, chalk, paying }: Doing): () => void {
    const t = this.time;
    const side = typeof p.face === 'number';
    const dir = p.face === -1 ? -1 : 1;
    const size = 0.95 * (p.size ?? 1) * tallness(p.shape);
    const y = p.y ?? (p.z < WALL_Z ? GALLERY_Y : 0);
    const { how, k: react } = stride === undefined ? this.reacting(p) : { how: 'nothing' as const, k: 0 };
    const joy = how === 'pump' || how === 'cheer' || how === 'wave';
    const pace = 0.8 + (p.phase % 1) * 0.5;
    const beat = t * pace + p.phase * 3;
    const sip = drink ? drink.sip * (1 - react) : 0;
    // The busy hand is the one on our side (or on the right, seen from the front or back). Cues go in the right hand, so drinks don't.
    const near = p.pool || p.face === 'front' || p.face === -1 ? 0 : 1;
    const lead = Math.floor(p.phase * 10) % 2 ? 1 : 0;
    const spare = drink || cue ? 1 - near : lead;
    const mix = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

    const hand = (h: 0 | 1): V3 | null => {
      const s = h ? 1 : -1;
      const rest: V3 = p.sit ? [-s * 0.03, -0.42, -0.34] : p.z < WALL_Z ? [-s * 0.05, -0.36, -0.3] : [s * 0.05, -0.55, -0.05];
      const holding = drink !== undefined && h === near;
      if (holding) {
        const low: V3 = atTable ? [-s * 0.02, -0.17, -0.44] : [-s * 0.02, -0.27, -0.28];
        return mix(mix(low, [-s * 0.13, 0.17, -0.25], sip), [s * 0.1, 0.42, -0.12], joy ? react : 0);
      }
      if (pouring && h === near && this.bar.barman.pouring) {
        const d = this.bar.barman.pouring;
        const [x, up] = d.drink === 'stout' ? [PUMP.x + (d.flowing ? 0.24 : 0.13), 0.44] : d.drink === 'cup' ? [COFFEE.x + 0.2, 0.3] : [WINE.x + 0.24, 0.33];
        // He's facing us, so his left is our right.
        return [p.x - x - s * 0.185, 1.1 + up - 1.42, p.z - 3.55];
      }
      if (knock !== undefined && h === near) {
        const k = clamp(Math.min(knock / 0.1, (0.95 - knock) / 0.2), 0, 1);
        const out = knock > 0.05 && knock < 0.62 ? 0.5 - 0.5 * Math.cos(((knock - 0.02) / 0.2) * 2 * Math.PI) : 0;
        return mix(rest, [0, 0.14, -0.32 - 0.1 * out], k);
      }
      if (watch > 0 && h === near) return mix(rest, [-s * 0.12, -0.06, -0.27], watch);
      if (hail && h !== near && react < 0.1) return [s * 0.1 + 0.03 * Math.sin(t * 5), 0.44, -0.12];
      const w = 0.6 * Math.sin(beat * 9) + 0.4 * Math.sin(beat * 14.3 + 1);
      const act: V3 | null =
        how === 'cheer' ? [s * 0.16 + 0.04 * Math.sin(beat * 12 + s), 0.47, -0.08]
        : how === 'wave' && h === spare ? [s * 0.12 + 0.16 * w, 0.46 - 0.06 * w * w, -0.1]
        : how === 'pump' && h === spare ? [s * 0.04, -0.02 + 0.34 * Math.abs(Math.sin(beat * 6)), -0.24]
        : how === 'clap' ? [-s * (0.165 - 0.09 * Math.abs(Math.sin(beat * 9))), -0.12, -0.3]
        : how === 'despair' ? [-s * 0.06, 0.29, -0.06]
        : null;
      if (act) return mix(rest, act, react);
      // Arms swing by themselves on the move.
      return stride !== undefined || rest[1] === -0.55 ? null : rest;
    };

    // They follow the match, with the odd glance elsewhere.
    const glance = react < 0.1 ? nowAndThen(t, p.phase * 1.7, 7 + (p.phase % 3), 1.6) : 0;
    const toCourt = Math.sign(COURT.width / 2 - p.x) * (p.face === 'front' ? -1 : 1);
    const q: Pose = {
      x: p.x, y, z: p.z, size, shape: p.shape, sit: !!p.sit, stride: stride ?? null,
      facing: p.face === 'front' ? Math.PI : p.face === 'back' ? 0 : (dir * Math.PI) / 2,
      up: how === 'cheer' || how === 'pump' ? react * 0.07 * Math.abs(Math.sin(t * 8 * pace + p.phase)) : 0,
      sink: how === 'slump' ? react : how === 'despair' ? react * 0.4 : 0,
      sway: 0.012 * Math.sin(t * 1.1 + p.phase * 3),
      hands: [hand(0), hand(1)],
      nod: (y > 0 ? -0.22 : -0.03) + 0.3 * sip - 0.35 * watch,
      turn: stride !== undefined || pouring ? 0 : side ? 0.5 * glance * dir : toCourt * (0.5 - 0.7 * glance),
      mouth: react > 0.3 ? (joy ? 0.9 : how === 'despair' ? 0.7 : 0) * react : 0,
      blink: blinkAt(t, p.phase / 7),
    };
    const out = world(q);
    const skin = p.look?.skin ?? p.skin ?? SKIN[0];
    const stick = cue ? this.cueInHand(q, chalk ? 'chalk' : stride !== undefined ? 'carried' : 'stood') : null;
    /** Hands are placed from the shoulders. */
    const reachFor = (h: 0 | 1, at: V3) => {
      const bare = crowdSkeleton({ ...q, hands: [null, null] });
      q.hands[h] = v3.sub(at, h ? bare.shR : bare.shL);
    };
    if (stick) {
      reachFor(1, stick.grip);
      q.grip = stick.dir;
      // The chalk sits on the tip, and twists there.
      if (chalk) reachFor(0, v3.add(stick.tip, [-0.055 + 0.012 * Math.sin(t * 13), 0.012, 0.045 + 0.012 * Math.cos(t * 13)]));
      if (chalk) q.nod = -0.3;
    }
    const slot: V3 = [POOL.x + SLOT.x, SLOT.y, POOL.z + POOL.halfD + POOL.rail + 0.1];
    if (paying) {
      // Down to the slot, their other hand on their knee; the coin comes out of a pocket first.
      const to = intoBody(q);
      const pocket: V3 = [-0.2, 0.98, -0.08];
      const { reach } = paying;
      const e = reach * reach * (3 - 2 * reach);
      const hand = to([slot[0] - 0.02, slot[1] + 0.09, slot[2] + 0.02 - 0.1 * paying.push]);
      q.bend = { k: 0.5 * e, hands: 1, left: v3.mix(pocket, hand, e), right: v3.mix([0.24, 0.88, -0.06], [0.17, 0.6, -0.36], e) };
      q.nod = -0.15;
    }
    // The glass leans back toward their mouth as it goes up, further the less there is left.
    const tip = sip * lerp(1.45, 0.75, drink?.level ?? 0);
    const upright: V3 = [0, Math.cos(tip), Math.sin(tip)];
    if (drink && near === 1) q.grip = upright;

    const base = this.cam.project(p.x, y, p.z);
    const s = base.scale * size;
    if (!p.sit) ellipse(ctx, base.x, base.y, 0.3 * s, 0.09 * s, 'rgba(8,10,18,0.35)');
    const sk = crowdSkeleton(q);
    const see = (v: V3) => onScreen(this.cam, out(v));
    const held: InHand = {};
    const hold = (under: boolean, draw: () => void) => {
      const k = under ? 'under' : 'over';
      const was = held[k];
      held[k] = () => {
        was?.();
        draw();
      };
    };
    const behind = p.face === 'back';
    if (drink) {
      const [elbow, wrist, shoulder] = near ? [sk.elbowR, sk.handR, sk.shR] : [sk.elbowL, sk.handL, sk.shL];
      const fore = v3.unit(v3.sub(wrist, elbow));
      // The palm faces in, across their body: the glass is against it.
      const upper = v3.unit(v3.sub(elbow, shoulder));
      const hinge: V3 = [upper[1] * fore[2] - upper[2] * fore[1], upper[2] * fore[0] - upper[0] * fore[2], upper[0] * fore[1] - upper[1] * fore[0]];
      const palm = near ? fore : Math.hypot(...hinge) > 0.2 && hinge[0] > 0 ? v3.unit(hinge) : ([1, 0, 0] as V3);
      const grip = near ? wrist : v3.add(wrist, fore, 0.05);
      const middle = v3.add(grip, palm, near ? 0.02 : PINT_R + 0.004);
      const [c, h, up] = [see(middle), see(grip), see(v3.add(middle, upright, 0.1))];
      const [ux, uy] = [up.x - c.x, up.y - c.y];
      const seen = Math.hypot(ux, uy);
      const along = seen > 0.01 ? { x: ux / seen, y: uy / seen } : { x: 0, y: -1 };
      const tilt = Math.atan2(along.x, -along.y);
      // End-on, it looks shorter.
      const tall = clamp(seen / (0.1 * s), 0.35, 1);
      const foot = { x: c.x - along.x * 0.085 * tall * s, y: c.y - along.y * 0.085 * tall * s };
      // Their hand's between us and it.
      const hidden = behind || (side && h.depth < c.depth - 0.02);
      hold(hidden, () => this.glass(ctx, foot, s, drink.drink, drink.level, tilt, 0, tall));
      if (!hidden) {
        const n = { x: -along.y, y: along.x };
        const to = n.x * (c.x - h.x) + n.y * (c.y - h.y);
        const k = Math.abs(to) > 0.01 * s ? Math.sign(to) : dir;
        hold(false, () => this.fingers(ctx, c, along, { x: n.x * k, y: n.y * k }, s, skin, -PINT_R, 0.022));
      }
    }
    if (stick) {
      const [butt, end, hand] = [out(stick.butt), out(stick.tip), out(sk.handR)];
      const d = v3.unit(v3.sub(end, butt));
      // Side-on to the left, their right hand is the far one.
      const under = behind || p.face === -1;
      hold(under, () => {
        this.cueStick(ctx, butt, end);
        if (!under) this.fist(ctx, hand, d, skin);
      });
      if (chalk) {
        const [l, n] = [see(v3.add(sk.handL, v3.unit(v3.sub(sk.handL, sk.elbowL)), 0.05)), onScreen(this.cam, end)];
        const r = 0.02 * s;
        hold(behind, () => {
          poly(ctx, [{ x: n.x - r, y: n.y - r * 1.6 }, { x: n.x + r, y: n.y - r * 1.6 }, { x: n.x + r, y: n.y + r * 0.3 }, { x: n.x - r, y: n.y + r * 0.3 }], '#3f8fd0');
          line(ctx, l, { x: lerp(l.x, n.x, 0.8), y: lerp(l.y, n.y, 0.8) - r }, dim(skin, 0.8), 0.022 * s);
        });
      }
    }
    if (paying?.coin) {
      const c = see(v3.add(sk.handL, v3.unit(v3.sub(sk.handL, sk.elbowL)), 0.1));
      hold(false, () => this.coin(ctx, c, s));
    }
    this.body(ctx, `${p.phase}`, crowdFigure(q, this.dress(p)), held, atTable);
    if (atTable) return () => this.body(ctx, `${p.phase}-upper`, crowdFigure(q, this.dress(p), true), held); // Back on top of the table from the waist up.
    return () => {};
  }

  private coin(ctx: CanvasRenderingContext2D, at: Pt, s: number): void {
    ellipse(ctx, at.x, at.y, 0.026 * s, 0.026 * s, '#8f7a34');
    ellipse(ctx, at.x - 0.003 * s, at.y - 0.004 * s, 0.021 * s, 0.021 * s, '#f0d777');
  }

  /** Two members hitting on Court 2: A plays the even beats, B the odd ones. */
  private courtTwo(ctx: CanvasRenderingContext2D): void {
    const beat = this.time / C2_BEAT;
    const n = Math.floor(beat);
    const f = beat - n;
    ctx.save();
    this.clipToCourtTwo(ctx);

    const players = [0, 1].map((who) => {
      // Their last hit, and the next one two beats later.
      const last = n % 2 === who ? n : n - 1;
      const since = (beat - last) * C2_BEAT;
      const a = this.c2Spot(last);
      const b = this.c2Spot(last + 2);
      const go = (t: number) => {
        const k = clamp((t - 0.35) / (C2_BEAT * 2 - 0.65), 0, 1);
        const e = k * k * (3 - 2 * k);
        return { x: lerp(a.x, b.x, e) - 0.55, z: lerp(a.z, b.z, e) + 0.1 };
      };
      const at = go(since);
      const ahead = go(since + 0.02);
      const vx = (ahead.x - at.x) / 0.02;
      const vz = (ahead.z - at.z) / 0.02;
      const until = C2_BEAT * 2 - since;
      const swing = since < SWING_TIMELINE.follow - SWING_TIMELINE.contact ? since + SWING_TIMELINE.contact : until < SWING_TIMELINE.contact ? SWING_TIMELINE.contact - until : null;
      const base = { kind: 'drive', side: 1, contactY: 0.8 } as const;
      return {
        who,
        inp: {
          ...at,
          facing: 0,
          speed: Math.hypot(vx, vz),
          vx,
          vz,
          runPhase: this.time * 11,
          anim: swing !== null ? { ...base, phase: 'swing' as const, t: swing } : until < 0.5 ? { ...base, phase: 'prep' as const, t: 0.5 - until } : null,
        },
      };
    });

    // To the front wall and back, with one bounce before the next hit.
    const from = this.c2Spot(n);
    const to = this.c2Spot(n + 1);
    const wallX = (from.x + to.x) / 2;
    const out = f < 0.35;
    const k = out ? f / 0.35 : (f - 0.35) / 0.65;
    const ball = out
      ? { x: lerp(from.x, wallX, k), y: lerp(0.8, 2.2, k), z: lerp(from.z, C2.z0, k) }
      : { x: lerp(wallX, to.x, k), y: k < 0.6 ? 2.2 * (1 - (k / 0.6) ** 2) : 0.8 * Math.sin(((k - 0.6) / 0.4) * (Math.PI / 2)), z: lerp(C2.z0, to.z, k) };

    players.sort((a, b) => a.inp.z - b.inp.z);
    for (const p of players) {
      const colors = { shirt: p.who ? '#4f7a58' : '#a08a4a', look: MEMBERS[p.who ? 4 : 3], racquet: RACQUETS[p.who ? 3 : 4], shorts: '#2b2e3a', shadow: false };
      if (realCrowd()) this.body(ctx, `court2-${p.who}`, pose({ inp: { ...p.inp, life: { key: this.c2Lives[p.who], time: this.time, seed: 0.3 + 0.4 * p.who } }, colors }));
      else drawRig(ctx, this.cam, p.inp, colors);
    }
    const b = this.cam.project(ball.x, ball.y, ball.z);
    ellipse(ctx, b.x, b.y, 1.8, 1.8, '#15161c');
    // A sheen across the glass.
    poly(ctx, [this.P(9.6, 0, WALL_Z), this.P(10.4, 0, WALL_Z), this.P(11.6, C2.h, WALL_Z), this.P(10.8, C2.h, WALL_Z)], 'rgba(200,215,240,0.07)');
    ctx.restore();
    // The window it's watched through: uprights and a sill.
    for (const x of [C2.x0 + 2.15, C2.x0 + 4.3]) this.panel(ctx, x - 0.05, x + 0.05, 0, C2.h, WALL_Z + 0.02, C2_FRAME);
    this.panel(ctx, C2.x0 - 0.15, C2.x1 + 0.15, 0, 0.1, WALL_Z + 0.02, C2_FRAME);
  }

  private galleryRail(ctx: CanvasRenderingContext2D): void {
    const z = WALL_Z + 0.1;
    this.panel(ctx, 6.8, 16, GALLERY_Y - 0.1, GALLERY_Y + 0.75, z, TIMBER);
    // Upright boards, all in one go.
    ctx.beginPath();
    for (let x = 7; x < 16; x += 0.22) {
      const [a, b] = [this.P(x, GALLERY_Y - 0.1, z), this.P(x, GALLERY_Y + 0.7, z)];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.strokeStyle = '#33221a';
    ctx.lineWidth = 2;
    ctx.stroke();
    this.panel(ctx, 6.8, 16, GALLERY_Y + 0.7, GALLERY_Y + 0.8, WALL_Z + 0.2, '#7a5a40');
    // The court's number, on a plate.
    const x = (C2.x0 + C2.x1) / 2 - 0.6;
    this.panel(ctx, x - 0.24, x + 0.24, GALLERY_Y + 0.03, GALLERY_Y + 0.57, z + 0.01, '#a9b1b5');
    const sign = this.cam.project(x, GALLERY_Y + 0.29, z + 0.01);
    text(ctx, '2', sign.x, sign.y, { size: 0.42 * sign.scale, color: '#262b35' });
  }

  /** Navy curtains, tied back. In front of the street, so not part of the painted building. */
  private curtains(ctx: CanvasRenderingContext2D): void {
    const z = WALL_Z + 0.03;
    const [top, tie, foot] = [PANE_Y1 + 0.12, 3.15, PANE_Y0 - 0.12];
    for (const [x, dir] of [[-1.62, -1], [-5.07, -1], [-5.07, 1], [-8.57, 1]]) {
      const at = (d: number, y: number) => this.P(x + d * dir, y, z);
      poly(ctx, [at(0, top), at(0.78, top), at(0.62, 4.3), at(0.2, tie), at(0.32, foot), at(0, foot)], '#1f2844');
      for (const d of [0.22, 0.5]) line(ctx, at(d, top), at(0.05 + d * 0.2, tie), '#2d3960', 2);
      line(ctx, at(0, tie), at(0.21, tie), '#8a7440', 2.5);
    }
  }

  /** A clock that's right. */
  private clock(ctx: CanvasRenderingContext2D): void {
    const c = this.cam.project(-0.85, 3.7, WALL_Z + 0.03);
    const r = 0.2 * c.scale;
    ellipse(ctx, c.x, c.y, r, r, '#56687a');
    ellipse(ctx, c.x, c.y, r * 0.84, r * 0.84, '#b4b6b0');
    const mins = this.opened + Math.floor(this.time / 60);
    for (const [turn, len, w] of [[mins / 720, 0.45, 2], [mins / 60, 0.7, 1.4]]) {
      const a = turn * Math.PI * 2;
      line(ctx, c, { x: c.x + Math.sin(a) * r * len, y: c.y - Math.cos(a) * r * len }, '#1d222c', w);
    }
  }

  private barCounter(ctx: CanvasRenderingContext2D): void {
    this.box(ctx, -10, -2.3, 0, 1.1, 3.3, 3.8, GREEN.front, '#8a6140', GREEN.side);
    // Rooftops along the front, as one shape.
    const roofs: Pt[] = [this.P(-10, 0.12, 3.8)];
    for (let i = 0, x = -10; x < -2.3; i++) {
      const [w, h] = ROOFS[i % ROOFS.length];
      const to = Math.min(x + w, -2.3);
      roofs.push(this.P(x, h, 3.8), this.P(to, h, 3.8));
      x = to;
    }
    poly(ctx, [...roofs, this.P(-2.3, 0.12, 3.8)], GREEN.skyline);
    this.panel(ctx, -10, -2.3, 0, 0.12, 3.8, GREEN.foot);
    this.panel(ctx, -10, -2.3, 1.03, 1.1, 3.8, '#6d4a31');
    // Two stouts, a wine and somebody's cup.
    for (const [x, drink] of [[-7.7, 'cup'], [-6.65, 'stout'], [-6.4, 'stout'], [-2.75, 'red']] as const) {
      this.glass(ctx, this.P(x, 1.1, 3.6), this.cam.project(x, 1.1, 3.6).scale, drink);
    }
    const pour = this.bar.barman.pouring;
    /** Points on the counter around `x`, in metres across and up. */
    const around = (x: number) => {
      const c = this.cam.project(x, 1.1, 3.55);
      return { s: c.scale, at: (dx: number, y: number): Pt => ({ x: c.x + dx * c.scale, y: c.y - y * c.scale }) };
    };
    /** The barman's arm, out to whatever he's pouring with. */
    const arm = (hand: Pt) => {
      if (realCrowd()) return;
      const { x, z } = this.bar.barman;
      const from = this.P(x + 0.17, 1.33, z);
      const s = this.cam.project(x, 1.33, z).scale;
      const elbow = { x: (from.x + hand.x) / 2 + 0.06 * s, y: Math.max(from.y, hand.y) + 0.05 * s };
      line(ctx, from, elbow, BAR_STAFF.shirt, 0.09 * s);
      line(ctx, elbow, hand, BAR_STAFF.skin ?? SKIN[0], 0.07 * s);
    };
    const stream = (from: Pt, to: Pt, color: string, s: number) => line(ctx, from, to, color, Math.max(1, 0.014 * s));

    // The stout tap, and only stout.
    {
      const { s, at } = around(PUMP.x);
      const stout = pour?.drink === 'stout' ? pour : null;
      const handle = stout?.flowing ? at(0.24, 0.42) : at(0.13, 0.48);
      line(ctx, at(0.13, 0), at(0.13, 0.32), '#b08d4a', 0.05 * s);
      line(ctx, at(0.13, 0.3), at(0, 0.3), '#b08d4a', 0.04 * s);
      line(ctx, at(0.13, 0.34), handle, '#1d1412', 0.04 * s);
      if (stout) {
        if (stout.flowing) stream(at(0, 0.29), at(0, 0.03 + 0.12 * stout.level), '#2a1710', s);
        this.glass(ctx, at(0, 0), s, 'stout', stout.level, 0, stout.cloud);
        arm(handle);
      }
    }
    // Wine comes out of a bottle: a red and a white standing ready, whichever's wanted in his hand.
    {
      const { s, at } = around(WINE.x);
      const wine = pour && (pour.drink === 'red' || pour.drink === 'white') ? pour : null;
      for (const [kind, x] of [['red', 0.32], ['white', 0.45]] as const) {
        const glassy = kind === 'red' ? '#1f3a2a' : '#8a9a5a';
        const pouring = wine?.drink === kind;
        // Foot of the bottle and the way it points: up, or tipped over the glass.
        const [fx, fy, ux, uy] = pouring ? [0.33, 0.36, -0.94, -0.34] : [x, 0, 0, 1];
        const along = (d: number) => at(fx + ux * d, fy + uy * d);
        ctx.save();
        ctx.lineCap = 'butt';
        line(ctx, along(0), along(0.2), glassy, 0.085 * s);
        line(ctx, along(0.06), along(0.14), '#d8cfb8', 0.087 * s);
        line(ctx, along(0.19), along(0.32), glassy, 0.034 * s);
        ctx.restore();
        if (pouring) {
          const lip = along(0.32);
          const foot = at(0, 0);
          stream(lip, { x: foot.x + 0.012 * s, y: foot.y - (0.1 + 0.06 * wine.level) * s }, kind === 'red' ? '#a3203f' : '#e3cf72', s);
          this.glass(ctx, foot, s, kind, wine.level);
          arm(along(0.1));
        }
      }
    }
    // The coffee machine.
    {
      const { s, at } = around(COFFEE.x);
      const cup = pour?.drink === 'cup' ? pour : null;
      poly(ctx, [at(-0.2, 0), at(0.2, 0), at(0.2, 0.42), at(-0.2, 0.42)], '#7d8592');
      poly(ctx, [at(-0.15, 0.03), at(0.15, 0.03), at(0.15, 0.25), at(-0.15, 0.25)], '#2a2f3b');
      poly(ctx, [at(-0.2, 0.36), at(0.2, 0.36), at(0.2, 0.42), at(-0.2, 0.42)], '#a4abb6');
      line(ctx, at(0, 0.27), at(0, 0.21), '#c3c8d0', 0.05 * s);
      const light = at(0.13, 0.31);
      ellipse(ctx, light.x, light.y, 0.018 * s, 0.018 * s, cup ? '#5be49b' : '#a3432f');
      if (cup) {
        stream(at(0, 0.2), at(0, 0.13), '#5a3a22', s);
        this.glass(ctx, at(0, 0.03), s, 'cup', cup.level);
        arm(at(0.2, 0.3));
      }
    }
  }

  /**
   * A drink with its foot at `at`, `level` full and leaning `tilt` (rad,
   * clockwise): what's in it stays level. `cloud`: how much of a stout has yet
   * to settle (it clears from the bottom up). A touch over life size, so you can
   * tell what everyone's having.
   */
  private glass(ctx: CanvasRenderingContext2D, at: Pt, s: number, drink: Drink, level = 1, tilt = 0, cloud = 0, tall = 1): void {
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    const pt = (x: number, y: number): Pt => ({ x: at.x + (x * cos + y * tall * sin) * s, y: at.y - (y * tall * cos - x * sin) * s });
    /** Both sides of a glass, from its half width at each height. */
    const outline = (half: [number, number][]) => [...half.map(([y, w]): [number, number] => [w, y]), ...[...half].reverse().map(([y, w]): [number, number] => [-w, y])];
    /** Fill the glass up to a surface that crosses its middle at height `top`. */
    const fill = (shape: [number, number][], top: number, color: string) => {
      const over = ([x, y]: [number, number]) => (y - top) * tall * cos - x * sin;
      const pts: Pt[] = [];
      shape.forEach((a, i) => {
        const b = shape[(i + 1) % shape.length];
        const [ha, hb] = [over(a), over(b)];
        if (ha <= 0) pts.push(pt(...a));
        if (ha * hb < 0) pts.push(pt(lerp(a[0], b[0], ha / (ha - hb)), lerp(a[1], b[1], ha / (ha - hb))));
      });
      if (pts.length > 2) poly(ctx, pts, color);
    };
    const wet = level > 0.01;
    if (drink === 'stout') {
      // Tulip pint: nearly black under a thick cream head, which thins as it goes down.
      const pint = outline([[0, 0.036], [0.12, 0.054], [0.155, 0.055], [0.198, 0.053]]);
      poly(ctx, pint.map(([x, y]) => pt(x, y)), 'rgba(205,218,235,0.32)');
      if (wet) {
        const top = lerp(0.012, 0.155, level);
        fill(pint, top + lerp(0.014, 0.043, level), '#eadcb8');
        if (cloud > 0) fill(pint, top, '#80573a');
        if (cloud < 1) fill(pint, top * (1 - cloud), '#140b0a');
      }
      line(ctx, pt(-0.028, 0.045), pt(-0.038, 0.14), 'rgba(255,255,255,0.3)', Math.max(0.7, 0.01 * s));
    } else if (drink === 'red' || drink === 'white') {
      // Foot, stem, and a bowl a bit under half full.
      const clear = 'rgba(205,218,235,0.75)';
      line(ctx, pt(-0.036, 0.004), pt(0.036, 0.004), clear, Math.max(1, 0.014 * s));
      line(ctx, pt(0, 0), pt(0, 0.09), clear, Math.max(1, 0.012 * s));
      const bowl = outline([[0.088, 0.014], [0.125, 0.048], [0.16, 0.05], [0.215, 0.038]]);
      poly(ctx, bowl.map(([x, y]) => pt(x, y)), 'rgba(205,218,235,0.3)');
      if (wet) fill(bowl, lerp(0.097, 0.157, level), drink === 'red' ? '#a3203f' : '#e3cf72');
    } else {
      poly(ctx, [pt(-0.035, 0), pt(0.035, 0), pt(0.05, 0.13), pt(-0.05, 0.13)], '#a9b7c4');
      line(ctx, pt(-0.05, 0.14), pt(0.05, 0.14), '#b9b3a4', Math.max(1, 0.03 * s));
    }
  }

  private barman(ctx: CanvasRenderingContext2D): void {
    const b = this.bar.barman;
    const held = b.carrying;
    this.person(ctx, { ...BAR_STAFF, x: b.x, z: b.z, face: b.face }, { stride: b.walking ? b.dist * 4.4 : undefined, drink: held ? { ...held, sip: 0 } : undefined, pouring: b.pouring !== null });
  }

  /** Everything on the floor between the bar and the court, furthest first: tables, drinkers, whoever's on their feet. */
  private barSide(ctx: CanvasRenderingContext2D, barmanDrawn: boolean): void {
    const things: { z: number; draw: () => void }[] = TABLES.map((t) => ({ z: t.z + 0.02, draw: () => this.table(ctx, t.x, t.z) }));
    this.bar.drinkers.forEach((d, i) => {
      const p = DRINKERS[i];
      if (p.sit) {
        const tub = i % 2 ? 'teal' : 'mustard';
        const turn = p.face === 1 ? 0 : Math.PI;
        // Whoever's in it goes between its far side and its near one.
        things.push({ z: p.z, draw: () => this.chairFar(ctx, p.x, p.z, turn, tub) }, { z: p.z + 0.035, draw: () => this.chairNear(ctx, p.x, p.z, turn, tub) });
      }
      const who = { ...p, x: d.x, z: d.z, face: d.face, sit: p.sit && d.seated };
      const doing: Doing = {
        stride: d.walking ? d.dist * 4.4 : undefined,
        drink: { drink: p.drink, level: d.level, sip: d.sip },
        hail: d.state === 'waiting' && d.served && !!p.sit,
      };
      let arm = () => {};
      doing.atTable = who.sit;
      things.push({ z: d.z + 0.01, draw: () => void (arm = this.person(ctx, who, doing)) });
      if (who.sit) things.push({ z: d.z + 0.03, draw: () => arm() });
    });
    if (!barmanDrawn) things.push({ z: this.bar.barman.z, draw: () => this.barman(ctx) });
    things.push(this.passerBy(ctx), ...this.poolTable(ctx));
    things.sort((a, b) => a.z - b.z);
    for (const t of things) t.draw();
  }

  private table(ctx: CanvasRenderingContext2D, x: number, z: number): void {
    const foot = this.cam.project(x, 0, z);
    const top = this.cam.project(x, 0.74, z);
    const s = top.scale;
    ellipse(ctx, foot.x, foot.y, 0.32 * s, 0.1 * s, '#171b28');
    line(ctx, foot, top, '#171b28', 0.07 * s);
    ellipse(ctx, top.x, top.y + 0.04 * s, 0.52 * s, 0.19 * s, '#3b2a22');
    ellipse(ctx, top.x, top.y, 0.52 * s, 0.19 * s, '#6d4d36');
    ellipse(ctx, top.x, top.y, 0.13 * s, 0.05 * s, '#8b8878');
    ellipse(ctx, top.x, top.y - 0.01 * s, 0.09 * s, 0.035 * s, '#a67c3c');
  }

  /** The pool table and whoever's playing: anyone bent over it has their legs behind it and the rest on top. */
  private poolTable(ctx: CanvasRenderingContext2D): { z: number; draw: () => void }[] {
    const { pool } = this;
    const far = POOL.z - POOL.halfD - POOL.rail;
    const things = [{ z: far, draw: () => this.table8(ctx) }, { z: LEDGE.z, draw: () => this.ledge(ctx) }];
    [...pool.players, ...pool.leavers].forEach((q) => {
      const shooting = q === pool.shooter;
      const chalk = shooting && pool.state === 'chalking';
      const paying = (shooting && pool.paying) || undefined;
      // With their back to us we'd see nothing of the chalking.
      const who: Person = { ...POOL_PLAYERS[q.who], pool: true, x: q.x, z: q.z, face: chalk && q.face === 'back' ? 1 : q.face };
      const down = shooting ? pool.bend : 0;
      // We look from the right, so anyone off its left-hand end is behind it.
      const near = POOL.z + POOL.halfD + POOL.rail;
      const z = q.x < POOL.x - POOL.halfW - POOL.rail && q.z < near ? Math.min(q.z, far - 0.01) : q.z;
      if (down > 0) {
        const parts = this.overCue(ctx, who, down);
        things.push({ z, draw: parts.legs }, { z: Math.max(q.z, far) + 0.01, draw: parts.rest });
        return;
      }
      const drink = q.glass ? { drink: q.seat.drink, level: q.level, sip: q.sip } : undefined;
      things.push({ z, draw: () => void this.person(ctx, who, { stride: q.striding ? q.dist * 4.4 : undefined, drink, cue: q.cue, chalk, paying }) });
    });
    return things;
  }

  private table8(ctx: CanvasRenderingContext2D): void {
    const { x, z, halfW: w, halfD: d, rail, height: h } = POOL;
    const [W, D] = [w + rail, d + rail];
    const shadow = [this.P(x - W, 0, z - D), this.P(x + W, 0, z - D), this.P(x + W, 0, z + D), this.P(x - W, 0, z + D)];
    poly(ctx, shadow, 'rgba(8,10,18,0.4)');
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) this.box(ctx, x + lx * (W - 0.12) - 0.06, x + lx * (W - 0.12) + 0.06, 0, h - 0.2, z + lz * (D - 0.1) - 0.06, z + lz * (D - 0.1) + 0.06, '#2e1f19', '#2e1f19', '#241813');
    this.box(ctx, x - W, x + W, h - 0.24, h + 0.02, z - D, z + D, '#4c3024', '#6b4430', '#38231b');
    this.ballTray(ctx);
    this.coinSlide(ctx);
    const flat = (u0: number, u1: number, v0: number, v1: number, fill: string) => poly(ctx, [this.P(x + u0, h, z + v0), this.P(x + u1, h, z + v0), this.P(x + u1, h, z + v1), this.P(x + u0, h, z + v1)], fill);
    flat(-w - 0.025, w + 0.025, -d - 0.025, d + 0.025, '#1f5a41');
    flat(-w, w, -d, d, '#2f7a58');
    // The lamp's pool of light on the cloth.
    flat(-w * 0.72, w * 0.72, -d * 0.7, d * 0.7, 'rgba(255,236,170,0.07)');
    line(ctx, this.P(x - 0.45, h, z - d), this.P(x - 0.45, h, z + d), 'rgba(230,240,230,0.25)', 1);
    for (const p of POCKETS) {
      const c = this.cam.project(x + p.x, h, z + p.z);
      ellipse(ctx, c.x, c.y, 0.062 * c.scale, 0.04 * c.scale, '#0d0f14');
    }
    const balls = this.pool.table.balls.map((b, n) => ({ ...b, n })).filter((b) => !b.down).sort((a, b) => a.z - b.z);
    for (const b of balls) {
      const c = this.cam.project(x + b.x, h + BALL_R, z + b.z);
      const r = BALL_R * c.scale;
      ellipse(ctx, c.x + r * 0.2, c.y + r * 0.7, r, r * 0.6, 'rgba(6,20,14,0.4)');
      ellipse(ctx, c.x, c.y, r, r, b.n === 0 ? '#ece7da' : b.n === 8 ? '#17181d' : b.n < 8 ? '#b8323a' : '#d9a92f');
      ellipse(ctx, c.x - r * 0.3, c.y - r * 0.35, r * 0.28, r * 0.25, 'rgba(255,255,255,0.55)');
    }
  }

  /** The window along the front, where potted balls wait until somebody pays. Then they run out to the right. */
  private ballTray(ctx: CanvasRenderingContext2D): void {
    const front = POOL.z + POOL.halfD + POOL.rail;
    const [x0, x1, y0, y1] = [POOL.x - 0.86, POOL.x + 0.3, 0.6, 0.71];
    this.panel(ctx, x0 - 0.02, x1 + 0.02, y0 - 0.02, y1 + 0.02, front, '#8a8f94');
    this.panel(ctx, x0, x1, y0, y1, front, '#120d0c');
    const { tray, dropping } = this.pool;
    const r = 0.036;
    tray.forEach((n, i) => {
      // Lined up from the right-hand end, and off that way in turn.
      const bx = x1 - r - i * r * 2.05 + dropping * dropping * 1.3;
      if (bx > x1 - r * 0.9) return;
      const c = this.cam.project(bx, y0 + r, front);
      const b = r * c.scale;
      ellipse(ctx, c.x, c.y, b, b, n === 8 ? '#2c2d35' : n < 8 ? '#a82e36' : '#c79a2a');
      ellipse(ctx, c.x - b * 0.3, c.y - b * 0.35, b * 0.28, b * 0.25, 'rgba(255,255,255,0.45)');
    });
  }

  /** The coin slot: a steel plate with a slide that goes in with the coin on it. */
  private coinSlide(ctx: CanvasRenderingContext2D): void {
    const front = POOL.z + POOL.halfD + POOL.rail;
    const [x, y] = [POOL.x + SLOT.x, SLOT.y];
    this.panel(ctx, x - 0.13, x + 0.13, y - 0.1, y + 0.1, front, '#5d646b');
    this.panel(ctx, x - 0.115, x + 0.115, y - 0.085, y + 0.085, front, '#b3bbc1');
    this.panel(ctx, x - 0.075, x + 0.075, y - 0.03, y + 0.015, front, '#14161a');
    const out = 0.1 * (1 - (this.pool.paying?.push ?? 0));
    if (out > 0.005) this.box(ctx, x - 0.055, x + 0.055, y - 0.025, y - 0.003, front, front + out, '#7c848b', '#d9dfe3', '#7c848b');
    // What it takes, in gold.
    this.coin(ctx, this.P(x, y + 0.052, front), 0.95 * this.cam.project(x, y, front).scale);
  }

  /** A tall round table for the glasses. */
  private ledge(ctx: CanvasRenderingContext2D): void {
    const foot = this.cam.project(LEDGE.x, 0, LEDGE.z);
    const top = this.cam.project(LEDGE.x, 1.02, LEDGE.z);
    const s = top.scale;
    ellipse(ctx, foot.x, foot.y, 0.2 * s, 0.07 * s, '#171b28');
    line(ctx, foot, top, '#171b28', 0.05 * s);
    ellipse(ctx, top.x, top.y + 0.03 * s, 0.2 * s, 0.075 * s, '#3b2a22');
    ellipse(ctx, top.x, top.y, 0.2 * s, 0.075 * s, '#6d4d36');
    this.pool.players.forEach((q, i) => {
      if (!q.holding && q.errand === 'none') this.glass(ctx, { x: top.x + (i ? 0.09 : -0.09) * s, y: top.y + 0.01 * s }, s, q.seat.drink, q.level);
      // A cue nobody's got hold of leans on it.
      if (!q.cue) {
        const side = i ? 0.1 : -0.1;
        const [butt, rim]: V3[] = [[LEDGE.x + side * 1.7, 0, LEDGE.z + 0.36], [LEDGE.x + side, 1.02, LEDGE.z + 0.18]];
        this.cueStick(ctx, butt, v3.add(butt, v3.unit(v3.sub(rim, butt)), CUE));
      }
    });
  }

  /** Someone getting down over the table to play a shot (or to rack them up): `k` = how far down, 0..1. */
  private overCue(ctx: CanvasRenderingContext2D, p: Person, k: number): { legs: () => void; rest: () => void } {
    const { pool } = this;
    const racking = pool.state === 'racking';
    const [dx, dz] = racking ? [-1, 0] : [pool.shot.dx, pool.shot.dz];
    const s = this.cam.project(p.x, 0.9, p.z).scale;
    /** `a` metres forward along the shot, `side` to their right, `y` up. */
    const at = (a: number, side: number, y: number): Pt => this.P(p.x + dx * a - dz * side, y, p.z + dz * a + dx * side);
    const skin = p.skin ?? SKIN[0];
    const hair = p.hair ?? '#2a1d18';
    // The cue ball, from where they stand; the hand it slides over is as far out as they can reach.
    const reach = Math.hypot(POOL.x + pool.cueBall.x - p.x, POOL.z + pool.cueBall.z - p.z);
    const tip = reach - BALL_R - pool.pull;
    const cueY = (a: number) => lerp(1.15, POOL.height + 0.035 + 0.1 * Math.max(0, tip - a), k);
    const bridge = Math.min(realCrowd() ? 0.78 : 0.86, reach - 0.2);
    const drawCue = () => {
      if (racking) return;
      line(ctx, at(tip - 1.45, 0.02, cueY(tip - 1.45)), at(tip - 0.85, 0.01, cueY(tip - 0.85)), '#4a2f22', 0.032 * s);
      line(ctx, at(tip - 0.85, 0.01, cueY(tip - 0.85)), at(tip, 0, cueY(tip)), '#d8b880', 0.02 * s);
    };
    /** The same, as a real body, and what's in its hands. */
    const real = (): { q: Pose; held: InHand } => {
      const from = p.face === 'front' ? Math.PI : p.face === 'back' ? 0 : ((p.face as number) * Math.PI) / 2;
      const round = Math.atan2(dx, -dz) - from;
      const q: Pose = {
        x: p.x, y: 0, z: p.z, size: 0.95 * tallness(p.shape), shape: p.shape, sit: false, stride: null, up: 0, sink: 0, sway: 0, hands: [null, null],
        facing: from + Math.atan2(Math.sin(round), Math.cos(round)) * clamp(k * 2, 0, 1),
        nod: 0.25 * k, turn: 0, mouth: 0, blink: blinkAt(this.time, p.phase / 7),
      };
      const to = intoBody(q);
      const on = (a: number, side: number, y: number): V3 => [p.x + dx * a - dz * side, y, p.z + dz * a + dx * side];
      if (racking) {
        q.bend = { k: k * 0.75, left: to(on(0.6, -0.12, 0.88)), right: to(on(0.6, 0.12, 0.88)) };
        return { q, held: {} };
      }
      // Down from how they were standing with it to how it lies for the shot.
      const e = k * k * (3 - 2 * k);
      const line = (a: number) => POOL.height + 0.035 + 0.1 * Math.max(0, tip - a);
      const up = this.cueInHand(q, 'stood');
      const butt = v3.mix(world(q)(up.butt), on(tip - CUE, 0, line(tip - CUE)), e);
      const way = v3.unit(v3.sub(v3.mix(world(q)(up.tip), on(tip, 0, line(tip)), e), butt));
      const end = v3.add(butt, way, CUE);
      // The back hand keeps its place on the cue, short of the end of it; the front one makes a bridge under it.
      const back = lerp(CUE - up.grip[1] * q.size, Math.min(1.28, reach - BALL_R + 0.1), e);
      const rest = crowdSkeleton(q).handL;
      const under = v3.sub(v3.add(butt, way, CUE - (tip - bridge)), [dx * 0.12, 0.025, dz * 0.12]);
      q.bend = { k, hands: 1, left: v3.mix(rest, to(under), e), right: to(v3.add(end, way, -back)) };
      const [o, d] = [to([p.x, 0, p.z]), to([p.x + way[0], way[1], p.z + way[2]])];
      q.grip = v3.unit(v3.sub(d, o));
      const hand = world(q)(crowdSkeleton(q).handR);
      const draw = () => this.cueStick(ctx, butt, end);
      return { q, held: dz < -0.3 ? { under: draw } : { over: () => (draw(), this.fist(ctx, hand, way, skin)) } };
    };
    const legs = () => {
      const c = at(0, 0, 0);
      ellipse(ctx, c.x, c.y, 0.28 * s, 0.08 * s, 'rgba(8,10,18,0.35)');
      if (realCrowd()) {
        const { q, held } = real();
        return this.body(ctx, `${p.phase}`, crowdFigure(q, this.dress(p)), held, true);
      }
      line(ctx, at(-0.06 * k, 0.07, 0.86), at(0.14 * k, 0.12, 0.05), '#1c2130', 0.13 * s);
      line(ctx, at(-0.06 * k, -0.07, 0.86), at(-0.18 * k, -0.1, 0.05), '#1c2130', 0.13 * s);
    };
    const rest = () => {
      // Leaning our way, they'd fold up into nothing: keep them a bit more upright.
      const f = Math.max(0, dz);
      const chest = at((0.4 - 0.2 * f) * k, 0, lerp(1.33, 1.09 + 0.12 * f, k));
      const [left, right] = racking ? [at(0.62, -0.1, 0.86), at(0.62, 0.1, 0.86)] : [at(lerp(0.3, bridge, k), -0.02, cueY(bridge) - 0.02), at(-0.1 - pool.pull, 0.03, cueY(-0.1))];
      const arm = (from: Pt, hand: Pt, elbow: Pt) => {
        line(ctx, from, elbow, p.shirt, 0.09 * s);
        line(ctx, elbow, hand, skin, 0.065 * s);
      };
      const shoulders = [at((0.38 - 0.18 * f) * k, -0.17, lerp(1.35, 1.12 + 0.12 * f, k)), at((0.34 - 0.18 * f) * k, 0.17, lerp(1.35, 1.12 + 0.12 * f, k))];
      const bent = at(-0.12 * k, 0.24 + 0.08 * f, lerp(1.1, 1.17 - 0.1 * f, k));
      const half = { x: (shoulders[0].x + left.x) / 2 + 0.1 * f * s, y: (shoulders[0].y + left.y) / 2 + 0.03 * s };
      const back = p.face === 'back';
      if (realCrowd()) {
        const { q, held } = real();
        return this.body(ctx, `${p.phase}-upper`, crowdFigure(q, this.dress(p), true), held);
      }
      const head = at((0.53 - 0.23 * f) * k, 0, lerp(1.55, 1.22 + 0.15 * f, k));
      const drawHead = () => {
        line(ctx, chest, head, skin, 0.09 * s);
        const way = typeof p.face === 'number' ? p.face : 0;
        if (p.cut === 'long') this.longHair(ctx, head, s, way, hair);
        ellipse(ctx, head.x, head.y, 0.105 * s, 0.13 * s, back ? hair : skin);
        if (back) return;
        this.hair(ctx, head, s, way, p);
        this.face(ctx, head, s, way, 'calm', p, skin);
      };
      // Going away from us, the head and arms are beyond the back.
      if (back) {
        drawCue();
        arm(shoulders[0], left, half);
        drawHead();
      }
      line(ctx, at(-0.06 * k, 0, 0.92), chest, p.shirt, 0.27 * s);
      line(ctx, shoulders[0], shoulders[1], p.shirt, 0.13 * s);
      if (!back) {
        if (f > 0.5) drawCue();
        drawHead();
        if (f <= 0.5) drawCue();
        arm(shoulders[0], left, half);
      }
      arm(shoulders[1], right, bent);
    };
    return { legs, rest };
  }

  /** The top of a tub chair's wall, from one arm round the back to the other, as [angle, how high]: the stretches of it on the far or the near side. */
  private tubWall(turn: number, near: boolean): [number, number][][] {
    const open = 0.9;
    const n = 14;
    const runs: [number, number][][] = [];
    let run: [number, number][] | null = null;
    for (let i = 0; i < n; i++) {
      const [u, v] = [i, i + 1].map((j) => open + ((2 * Math.PI - 2 * open) * j) / n);
      if (Math.sin(turn + (u + v) / 2) > 0 !== near) {
        run = null;
        continue;
      }
      // Arms low, sweeping up to the back.
      const top = (a: number): [number, number] => {
        const k = clamp((-Math.cos(a) + 0.35) / 1.1, 0, 1);
        return [turn + a, 0.62 + 0.2 * k * k * (3 - 2 * k)];
      };
      if (!run) runs.push((run = [top(u)]));
      run.push(top(v));
    }
    return runs;
  }

  /** Its shadow, legs, seat and the inside of the far side: all that goes behind whoever's in it. */
  private chairFar(ctx: CanvasRenderingContext2D, x: number, z: number, turn: number, tub: Tub): void {
    const c = TUB[tub];
    const on = (a: number, r: number, y: number): Pt => this.P(x + r * Math.cos(a), y, z + r * Math.sin(a));
    const ring = (r: number, y: number) => Array.from({ length: 20 }, (_, i) => on((i / 20) * 2 * Math.PI, r, y));
    const s = this.cam.project(x, 0, z).scale;
    poly(ctx, ring(0.42, 0), 'rgba(8,10,18,0.35)');
    for (const a of [0.7, 2.4, -2.4, -0.7]) line(ctx, on(turn + a, 0.27, 0.3), on(turn + a, 0.35, 0), '#a77d4c', 0.045 * s);
    const wall = this.tubWall(turn, false);
    for (const run of wall) poly(ctx, [...run.map(([a, y]) => on(a, 0.37, y)), ...run.map(([a]) => on(a, 0.33, 0.4)).reverse()], c.inn);
    // The front of the seat, down to the frame.
    for (const y of [0.27, 0.35]) poly(ctx, ring(0.32, y), c.out);
    poly(ctx, ring(0.33, 0.43), c.seat);
    this.piping(ctx, on, wall, c.rim, s);
  }

  /** The outside of the near side, over their hips. */
  private chairNear(ctx: CanvasRenderingContext2D, x: number, z: number, turn: number, tub: Tub): void {
    const c = TUB[tub];
    const on = (a: number, r: number, y: number): Pt => this.P(x + r * Math.cos(a), y, z + r * Math.sin(a));
    const wall = this.tubWall(turn, true);
    for (const run of wall) poly(ctx, [...run.map(([a, y]) => on(a, 0.37, y)), ...run.map(([a]) => on(a, 0.31, 0.25)).reverse()], c.out);
    this.piping(ctx, on, wall, c.rim, this.cam.project(x, 0, z).scale);
  }

  private piping(ctx: CanvasRenderingContext2D, on: (a: number, r: number, y: number) => Pt, wall: [number, number][][], color: string, s: number): void {
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.06 * s;
    ctx.beginPath();
    for (const run of wall) {
      run.forEach(([a, y], i) => {
        const p = on(a, 0.36, y);
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
    }
    ctx.stroke();
  }

  private bench(ctx: CanvasRenderingContext2D): void {
    for (const z of [4.6, 7.2]) line(ctx, this.P(BENCH_X, 0, z), this.P(BENCH_X, 0.4, z), '#171b28', 5);
    this.box(ctx, BENCH_X - 0.2, BENCH_X + 0.3, 0.38, 0.46, 4.4, 7.4, '#5b412f', '#75543a', '#4a3527');
    // Kit bag beside it, a racket handle sticking out.
    line(ctx, this.P(9.5, 0.3, 7.9), this.P(9.2, 0.65, 7.9), '#8b8f9c', 3);
    this.box(ctx, 9.35, 10, 0, 0.32, 7.75, 8.05, '#7b3b42', '#8c4850', '#642f36');
  }

  /** Someone wanders up to the glass, watches for a while and goes off again: one side of the court, then the other. */
  private passerBy(ctx: CanvasRenderingContext2D): { z: number; draw: () => void } {
    const d = this.time * 1.35 + 5;
    const lap = Math.floor(d / VISIT);
    const right = lap % 2 === 1;
    const u = d % VISIT;
    const [from, to, z] = right ? [16, 7.3, 3.7] : [-10, -0.8, 5.1];
    const walk = Math.abs(to - from);
    const watching = u >= walk && u <= VISIT - walk;
    const gone = u < walk ? u : watching ? walk : VISIT - u;
    const dir = Math.sign(to - from) as 1 | -1;
    const looks = lap % 3;
    const who: Person = { x: from + dir * gone, z, face: u > VISIT - walk ? (-dir as 1 | -1) : dir, shirt: ['#5f7f8a', '#8a6a3a', '#7a4a68'][looks], hair: ['#2a1d18', '#7a7774', '#59402c'][looks], skin: SKIN[looks], phase: 0 };
    return { z, draw: () => this.person(ctx, who, watching ? {} : { stride: u * 4.4 }) };
  }

  /**
   * The club dog, asleep by the tables. Now and then he lifts his head to watch
   * for a bit, and the odd point wakes him: a scruffy white terrier
   * with dark folded ears and tan round the eyes, drawn from life. Yours,
   * whatever anyone says.
   */
  private dog(ctx: CanvasRenderingContext2D): void {
    // How far up his head is (0 = asleep): slowly up, and slowly down again.
    const woken = this.cheering && hash(this.points) < 0.2 ? clamp(Math.min((CHEER_TIME - this.cheerLeft) * 2, this.cheerLeft * 2), 0, 1) : 0;
    const up = Math.max(woken, nowAndThen(this.time, 3, 45, 6));
    const awake = up > 0.5;
    const pleased = awake && woken > 0 && this.winner === 0;
    const sulking = awake && woken > 0 && this.winner === 1;
    const c = this.cam.project(-1.9, 0, 9.35);
    const s = c.scale;
    const at = (dx: number, y: number): Pt => ({ x: c.x + dx * s, y: c.y - y * s });
    const blob = (dx: number, y: number, rx: number, ry: number, fill: string) => {
      const o = at(dx, y);
      ellipse(ctx, o.x, o.y, rx * s, ry * s, fill);
    };
    const [coat, shade, light, ticking] = ['#cbc1b4', '#a89d92', '#ddd5c9', '#6f6a68'];
    const [ear, tan, ink] = ['#38231a', '#9c6238', '#14100f'];
    const hair = Math.max(1, 0.012 * s);
    const breath = 0.008 * Math.sin(this.time * 1.6);
    const wag = pleased ? 0.04 * Math.sin(this.time * 7) : 0;

    ellipse(ctx, c.x, c.y, 0.62 * s, 0.17 * s, '#4a3140');
    ellipse(ctx, c.x, c.y, 0.53 * s, 0.13 * s, '#583b4b');
    // Tail, back and haunch.
    line(ctx, at(-0.38, 0.15), at(-0.52, 0.22 + wag), coat, 0.055 * s);
    blob(-0.1, 0.15, 0.33, 0.14 + breath, coat);
    blob(-0.29, 0.12, 0.15, 0.125, coat);
    ctx.save();
    ctx.globalAlpha = 0.22;
    // Grey ticking: small flecks along the lie of the coat.
    for (let k = 0; k < 18; k++) {
      const [x, y] = [-0.37 + 0.36 * hash(k), 0.13 + 0.1 * hash(k + 40)];
      line(ctx, at(x, y), at(x - 0.028, y - 0.006), ticking, (0.014 + 0.012 * hash(k + 80)) * s);
    }
    ctx.restore();
    line(ctx, at(-0.17, 0.09), at(-0.19, 0.02), shade, hair);
    // A back foot tucked under, pads showing, and the front legs stretched out.
    blob(-0.11, 0.03, 0.055, 0.03, coat);
    blob(-0.095, 0.03, 0.022, 0.015, ink);
    line(ctx, at(0.08, 0.07), at(0.2, 0.015), shade, 0.07 * s);
    line(ctx, at(0.14, 0.07), at(0.43, 0.02), coat, 0.07 * s);

    // The head faces us: chin on the paws, or up when there's something to see.
    const hx = 0.25;
    const hy = 0.17 + 0.05 * up;
    line(ctx, at(0.08, 0.17), at(hx - 0.02, hy), coat, 0.18 * s);
    // Scruff standing up along the neck.
    for (let k = 0; k < 6; k++) line(ctx, at(0.02 + k * 0.025, 0.25 + k * 0.004), at(-0.005 + k * 0.025, 0.285 + (k % 2) * 0.012), coat, hair);
    blob(hx, hy + 0.02, 0.118, 0.115, coat);
    // Tan between ear and eye, the white blaze left between them.
    for (const d of [-1, 1]) blob(hx + d * 0.083, hy + 0.05, 0.034, 0.062, tan);
    blob(hx, hy - 0.045, 0.082, 0.07, light);
    // Beard.
    for (let k = -3; k <= 3; k++) line(ctx, at(hx + k * 0.021, hy - 0.09), at(hx + k * 0.025, hy - 0.128 + Math.abs(k) * 0.007), light, hair * 1.3);
    // Ears folded over: a little lifted when he's pleased, flat when he isn't.
    const lift = pleased ? 0.02 : sulking ? -0.025 : 0;
    for (const d of [-1, 1]) {
      poly(ctx, [at(hx + d * 0.05, hy + 0.125), at(hx + d * 0.105, hy + 0.15 + lift), at(hx + d * 0.15, hy + 0.11 + lift), at(hx + d * 0.178, hy + 0.012 + lift * 1.6), at(hx + d * 0.13, hy + 0.035 + lift), at(hx + d * 0.1, hy + 0.09)], ear);
    }
    for (const d of [-1, 1]) {
      const [ex, ey] = [hx + d * 0.054, hy + 0.03];
      if (awake) {
        blob(ex, ey, 0.024, 0.025, ink);
        blob(ex + 0.006, ey + 0.009, 0.007, 0.007, '#ffffff');
        // Worried eyebrows.
        if (sulking) line(ctx, at(ex - d * 0.022, ey + 0.047), at(ex + d * 0.022, ey + 0.032), ear, hair * 1.3);
      } else {
        // Shut: a soft curve.
        const lid = at(ex, ey + 0.012);
        ctx.beginPath();
        ctx.arc(lid.x, lid.y, 0.024 * s, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.strokeStyle = ink;
        ctx.lineWidth = hair * 0.8;
        ctx.stroke();
      }
    }
    // The corners of the mouth: a small smile, a droop, or flat.
    const droop = sulking ? 0.014 : pleased ? -0.012 : 0.002;
    for (const d of [-1, 1]) line(ctx, at(hx, hy - 0.08), at(hx + d * 0.034, hy - 0.08 - droop), ink, hair);
    blob(hx, hy - 0.04, 0.033, 0.027, ink);
    blob(hx - 0.008, hy - 0.03, 0.01, 0.005, '#55504f');
  }

  /** The thickness of the court's glass side walls, green at the edge like any thick glass. */
  private wallEdges(ctx: CanvasRenderingContext2D): void {
    const { width: W, length: L, wallHeight: H, backOut } = COURT;
    const top = backOut + 0.35;
    for (const [x, out] of [[0, -0.05], [W, W + 0.05]]) {
      poly(ctx, [this.P(x, H, 0), this.P(out, H, 0), this.P(out, top, L), this.P(x, top, L)], 'rgba(190,232,222,0.55)');
      poly(ctx, [this.P(x, 0, L), this.P(out, 0, L), this.P(out, top, L), this.P(x, top, L)], 'rgba(130,190,176,0.7)');
    }
  }

  /**
   * Where an arm goes in a reaction (elbow and hand from the shoulder), or
   * null if it stays put. `dir`: side-on facing, 0 if facing us or away.
   */
  private armFor(how: Reaction, arm: number, one: boolean, dir: number, t: number): { ex: number; ey: number; hx: number; hy: number } | null {
    switch (how) {
      case 'cheer':
        return { ex: arm * 0.13, ey: 0.16, hx: arm * 0.18 + 0.04 * Math.sin(t * 12 + arm), hy: 0.42 };
      case 'wave': {
        // Two rhythms that never quite line up: properly erratic.
        const w = 0.6 * Math.sin(t * 9) + 0.4 * Math.sin(t * 14.3 + 1);
        return one ? { ex: arm * 0.13 + 0.03 * w, ey: 0.17, hx: arm * 0.13 + 0.17 * w, hy: 0.41 - 0.07 * w * w } : null;
      }
      case 'pump': {
        const k = Math.abs(Math.sin(t * 6));
        const x = dir || arm;
        return one ? { ex: x * 0.2, ey: -0.12 + 0.2 * k, hx: x * 0.15, hy: 0.08 + 0.32 * k } : null;
      }
      case 'clap': {
        const gap = 0.09 * Math.abs(Math.sin(t * 9));
        return dir ? { ex: dir * 0.14, ey: -0.2, hx: dir * 0.3, hy: -0.08 + arm * gap } : { ex: arm * 0.1, ey: -0.22, hx: arm * (gap - 0.15), hy: -0.08 };
      }
      case 'despair':
        // Hands on head.
        return { ex: arm * 0.16 + dir * 0.06, ey: 0.14, hx: dir ? dir * 0.02 : arm * -0.08, hy: 0.29 };
      default:
        return null;
    }
  }

  /** Eyes, brows and mouth, a little over life size so they read from the court. `dir`: side-on facing, 0 if facing us. */
  private face(ctx: CanvasRenderingContext2D, head: Pt, s: number, dir: number, mood: Mood, p: Person, skin: string): void {
    const at = (x: number, y: number): Pt => ({ x: head.x + x * s, y: head.y - y * s });
    const ink = '#1d1412';
    const w = Math.max(0.9, 0.016 * s);
    const t = this.time;
    /** A curved stroke through three points. */
    const curve = (a: Pt, b: Pt, c: Pt, color: string) => {
      line(ctx, a, b, color, w);
      line(ctx, b, c, color, w);
    };
    if (dir) ellipse(ctx, at(dir * 0.105, -0.012).x, at(0, -0.012).y, 0.022 * s, 0.022 * s, skin);
    const blink = mood !== 'shock' && (t + p.phase * 2.3) % (2.8 + (p.phase % 1.7)) < 0.13;
    // They watch the match, with the odd glance elsewhere.
    const glance = mood === 'calm' ? nowAndThen(t, p.phase * 1.7, 7 + (p.phase % 3), 1.2) : 0;
    const look = (dir || Math.sign(COURT.width / 2 - p.x)) * (1 - 1.7 * glance);
    for (const e of dir ? [dir * 0.056] : [-0.043, 0.043]) {
      const y = dir ? 0.004 : -0.004;
      if (mood === 'joy') curve(at(e - 0.026, y - 0.008), at(e, y + 0.018), at(e + 0.026, y - 0.008), ink);
      else if (blink) line(ctx, at(e - 0.024, y), at(e + 0.024, y), ink, w);
      else {
        // Plain dark eyes: whites this small just look like staring.
        const open = mood === 'shock' ? 1.25 : mood === 'glum' ? 0.8 : 1;
        const eye = at(e + look * 0.007, y - 0.003);
        ellipse(ctx, eye.x, eye.y, 0.0125 * s, 0.0155 * open * s, ink);
      }
      if (mood === 'shock' || mood === 'glum') {
        // Brows up in the middle: worried.
        const inner = dir || -Math.sign(e);
        line(ctx, at(e - inner * 0.027, y + 0.038), at(e + inner * 0.027, y + 0.058), ink, w);
      }
    }
    const m = dir * 0.062;
    const my = -0.066;
    if (mood === 'joy') {
      const mouth = at(m, my);
      ellipse(ctx, mouth.x, mouth.y, (dir ? 0.026 : 0.038) * s, 0.028 * s, '#5a1a1a');
    } else if (mood === 'shock') {
      const mouth = at(m, my - 0.006);
      ellipse(ctx, mouth.x, mouth.y, 0.018 * s, 0.026 * s, '#5a1a1a');
    } else {
      const bend = mood === 'smile' ? -0.018 : mood === 'glum' ? 0.016 : -0.007;
      const half = dir ? 0.02 : 0.027;
      curve(at(m - half, my - bend / 2), at(m, my + bend / 2), at(m + half, my - bend / 2), '#74402f');
    }
  }

  /**
   * Hair that grows out of the head, not a lid on top: right round the skull,
   * down past the temples, with a hairline. `dir`: side-on facing, 0 if facing us.
   */
  private hair(ctx: CanvasRenderingContext2D, head: Pt, s: number, dir: number, p: Person): void {
    const color = p.hair ?? '#2a1d18';
    const on = (x: number, y: number): Pt => ({ x: head.x + (dir || 1) * x * 0.105 * s, y: head.y - y * 0.13 * s });
    /** Round the outside of the skull, a little proud of it (more on top). */
    const round = (from: number, to: number) =>
      Array.from({ length: 13 }, (_, i) => {
        const a = lerp(from, to, i / 12);
        const out = 1.06 + 0.09 * Math.max(0, Math.sin(a));
        return on(Math.cos(a) * out, Math.sin(a) * out);
      });
    if (dir) {
      // From the forehead over the back to the nape, round behind the ear, and forward in a sideburn.
      const brow: [number, number][] = p.cut === 'receding' ? [[0.02, 0.5], [0.05, 0.86]] : [[0.3, 0.42], [0.72, 0.62]];
      poly(ctx, [...round(p.cut === 'receding' ? 1.35 : 0.72, 3.8), on(-0.5, -0.6), on(-0.36, -0.2), on(-0.28, 0.12), on(-0.04, 0.12), on(0.02, -0.22), on(0.2, -0.2), on(0.2, 0.2), ...brow.map(([x, y]) => on(x, y))], color);
      return;
    }
    const hairline: [number, number][] =
      p.cut === 'receding' ? [[-0.74, 0.5], [-0.62, 0.86], [-0.2, 0.74], [0.2, 0.74], [0.62, 0.86], [0.74, 0.5]]
      : p.cut === 'parted' ? [[-0.76, 0.32], [-0.5, 0.42], [0.05, 0.5], [0.42, 0.74], [0.66, 0.56], [0.78, 0.3]]
      : [[-0.76, 0.32], [-0.6, 0.56], [-0.22, 0.6], [0.24, 0.55], [0.6, 0.56], [0.76, 0.32]];
    poly(ctx, [...round(-0.12, Math.PI + 0.12), on(-0.84, -0.2), ...hairline.map(([x, y]) => on(x, y)), on(0.84, -0.2)], color);
    if (p.look?.headband) poly(ctx, [on(-1, 0.34), on(-0.88, 0.62), on(0, 0.72), on(0.88, 0.62), on(1, 0.34), on(0, 0.44)], '#d5d8da');
  }

  /** What hangs behind the head, drawn before it. */
  private longHair(ctx: CanvasRenderingContext2D, head: Pt, s: number, dir: number, color: string): void {
    const on = (x: number, y: number): Pt => ({ x: head.x + x * s, y: head.y - y * s });
    if (dir) poly(ctx, [on(0, 0.13), on(-dir * 0.09, 0.09), on(-dir * 0.125, -0.02), on(-dir * 0.13, -0.17), on(-dir * 0.09, -0.225), on(-dir * 0.02, -0.19), on(dir * 0.01, -0.05)], color);
    else poly(ctx, [on(-0.07, 0.11), on(-0.122, 0.02), on(-0.135, -0.14), on(-0.1, -0.2), on(0.1, -0.2), on(0.135, -0.14), on(0.122, 0.02), on(0.07, 0.11)], color);
  }

  /** A member, about 1.75 m tall. Returns what draws their near arm, for anyone `atTable`. */
  private person(ctx: CanvasRenderingContext2D, p: Person, { stride, drink, hail, atTable, pouring, knock, watch = 0, cue, chalk, paying }: Doing = {}): () => void {
    if (realCrowd()) return this.realPerson(ctx, p, { stride, drink, hail, atTable, pouring, knock, watch, cue, chalk, paying });
    const base = this.cam.project(p.x, p.y ?? (p.z < WALL_Z ? GALLERY_Y : 0), p.z);
    const s = base.scale * (p.size ?? 1);
    const t = this.time;
    const side = typeof p.face === 'number';
    const dir = p.face === -1 ? -1 : 1;
    const { how, k: react } = stride === undefined ? this.reacting(p) : { how: 'nothing' as const, k: 0 };
    const joy = how === 'pump' || how === 'cheer' || how === 'wave';
    // Everyone at their own pace.
    const pace = 0.8 + (p.phase % 1) * 0.5;
    const bounce = how === 'cheer' || how === 'pump' ? react * 0.07 * Math.abs(Math.sin(t * 8 * pace + p.phase)) : 0;
    const sink = how === 'slump' ? react : how === 'despair' ? react * 0.4 : 0;
    const sway = 0.012 * Math.sin(t * 1.1 + p.phase * 3);
    const at = (x: number, y: number): Pt => ({ x: base.x + x * s, y: base.y - y * s });
    const legs = p.legs ?? '#1c2130';
    const skin = p.skin ?? SKIN[0];
    const hair = p.hair ?? '#2a1d18';

    // Hips: on a seat or at standing height.
    const hip = (p.sit ? 0.52 : 0.86) + (p.sit ? bounce * 0.5 : bounce);
    if (!p.sit) ellipse(ctx, base.x, base.y, 0.26 * s, 0.07 * s, 'rgba(8,10,18,0.35)');
    if (p.sit) {
      for (const d of [0, 0.07]) {
        line(ctx, at(0, hip), at(dir * (0.4 - d), 0.5), legs, 0.14 * s);
        line(ctx, at(dir * (0.4 - d), 0.5), at(dir * (0.42 - d * 2), 0.06), legs, 0.11 * s);
      }
    } else if (stride !== undefined && !side) {
      // Coming or going: the feet just lift in turn.
      for (const d of [-0.09, 0.09]) {
        const lift = Math.max(0, Math.sin(stride) * Math.sign(d)) * 0.12;
        line(ctx, at(d * 0.7, hip), at(d, 0.45 + lift * 0.7), legs, 0.13 * s);
        line(ctx, at(d, 0.45 + lift * 0.7), at(d * 0.9, 0.05 + lift), legs, 0.11 * s);
      }
    } else if (stride !== undefined) {
      for (const k of [0, Math.PI]) {
        const a = Math.sin(stride + k);
        const lift = Math.max(0, Math.cos(stride + k)) * 0.09;
        line(ctx, at(0, hip), at(dir * (a * 0.14 + 0.05), 0.45 + lift), legs, 0.13 * s);
        line(ctx, at(dir * (a * 0.14 + 0.05), 0.45 + lift), at(dir * a * 0.3, 0.05 + lift), legs, 0.11 * s);
      }
    } else for (const d of [-0.09, 0.09]) line(ctx, at(d * 0.7, hip), at(d + (side ? 0.02 : 0), 0.05 + bounce), legs, 0.13 * s);

    // Torso, neck, head.
    const shoulder = hip + 0.52;
    const half = side ? 0.13 : 0.19;
    const lean = sway + (p.sit ? dir * 0.05 : 0);
    const lead = Math.floor(p.phase * 10) % 2 ? 1 : -1;
    const sip = drink ? drink.sip * (1 - react) : 0;
    // Head back for the last of it.
    const headX = lean + (side ? dir * (0.03 - 0.02 * sip) : 0);
    /** An arm: at rest, swinging, reacting to a point, or lifting a drink. Side-on, 1 is the near one. */
    const drawArm = (arm: -1 | 1) => {
      if (pouring && arm === 1) return;
      const from = at(lean + arm * half * (side ? 0.2 : 0.95), shoulder - 0.05);
      const holding = drink !== undefined && arm === 1;
      const swing = stride === undefined ? 0 : 0.5 * arm * Math.sin(stride);
      const onCue = cue && arm === (drink ? -1 : 1);
      const across = side ? dir : arm;
      const rest = onCue
        ? { ex: across * 0.13, ey: -0.2, hx: across * 0.24, hy: -0.16 }
        : holding && (stride !== undefined || !side || !p.sit)
        ? side
          ? { ex: dir * 0.06, ey: -0.25, hx: dir * 0.28, hy: -0.2 }
          : { ex: 0.08, ey: -0.24, hx: 0.14, hy: -0.12 }
        : side && stride !== undefined
          ? { ex: dir * 0.26 * Math.sin(swing), ey: -0.26 * Math.cos(swing), hx: dir * (0.26 * Math.sin(swing) + 0.23 * Math.sin(swing + 0.4)), hy: -0.26 * Math.cos(swing) - 0.23 * Math.cos(swing + 0.4) }
          : holding
            // The glass stands on the table.
            ? { ex: dir * 0.16, ey: -0.2, hx: dir * 0.43 - 0.026, hy: -0.14 }
          : side
            ? { ex: dir * (p.sit ? 0.12 : 0.02), ey: -0.25, hx: dir * (p.sit ? 0.36 : 0.16), hy: p.sit ? -0.24 : -0.46 }
            : p.z < WALL_Z
              ? { ex: arm * 0.1, ey: -0.24, hx: arm * -0.02, hy: -0.44 }
              : { ex: arm * 0.05, ey: -0.27, hx: arm * 0.02, hy: -0.5 };
      // Someone with a drink raises it to good news, and keeps that arm out of everything else.
      // One-armed reactions use their favourite arm, or the free one.
      const one = arm === (drink || cue ? -1 : lead);
      const a = onCue ? null : this.armFor(how, arm, one, side ? dir : 0, t * pace + p.phase * 3);
      const up = hail && arm === -1 && react < 0.1;
      // Knuckles on the glass: up, three raps, and down.
      const rap = knock === undefined || arm !== 1 ? null : { k: clamp(Math.min(knock / 0.1, (0.95 - knock) / 0.2), 0, 1), out: knock > 0.05 && knock < 0.62 ? 0.5 - 0.5 * Math.cos(((knock - 0.02) / 0.2) * 2 * Math.PI) : 0 };
      const look = arm === 1 && !rap && react < 0.1 ? watch : 0;
      const chalking = chalk && arm === -1 && react < 0.1;
      const slot = paying && arm === 1 ? this.P(POOL.x + SLOT.x, SLOT.y, POOL.z + POOL.halfD + POOL.rail + 0.1 * (1 - paying.push)) : null;
      const act = chalking
        // On top of the tip.
        ? { ex: dir * 0.12, ey: -0.1, hx: (side ? dir * 0.24 + half * 0.4 : 0.24 + half * 1.9) + 0.015 * Math.sin(t * 16), hy: CUE + 0.02 - shoulder + 0.05 }
        : slot
        ? { ex: dir * 0.14, ey: -0.24, hx: (slot.x - from.x) / s, hy: (from.y - slot.y) / s }
        : rap
        ? { ex: dir * 0.2, ey: -0.06, hx: dir * (0.3 + 0.1 * rap.out), hy: 0.17 }
        : look > 0
          ? { ex: dir * 0.12, ey: -0.2, hx: dir * 0.24, hy: 0 }
          : up
        ? { ex: dir * 0.1, ey: 0.14, hx: dir * (0.12 + 0.03 * Math.sin(t * 5)), hy: 0.4 }
        : holding ? (joy ? { ex: arm * 0.12, ey: 0.16, hx: arm * 0.17, hy: 0.42 } : null) : a;
      // Tipped further the less there is left, until the near side of the rim is at their lips.
      const tilt = holding ? -dir * sip * lerp(1.45, 0.75, drink.level) : 0;
      const [c, n] = [Math.cos(tilt), Math.sin(tilt)];
      const [gx, gy] = [dir * 0.05, -0.115];
      const lips = { x: headX + (side ? dir * 0.09 : 0.03) - (lean + arm * half * (side ? 0.2 : 0.95)), y: 0.185 };
      const mouth = { ex: dir * (side ? 0.2 : 0.1), ey: -0.1, hx: lips.x + gx * c + gy * n, hy: lips.y + gy * c - gx * n };
      const lift = holding ? sip : 0;
      const mix = (k: 'ex' | 'ey' | 'hx' | 'hy') => lerp(lerp(rest[k], mouth[k], lift), act ? act[k] : rest[k], act ? (chalking ? 1 : slot ? paying!.reach : rap ? rap.k : look || (up ? 1 : react)) : 0);
      const elbow = { x: from.x + mix('ex') * s, y: from.y - mix('ey') * s };
      const hand = { x: from.x + mix('hx') * s, y: from.y - mix('hy') * s };
      // Held most of the way up, so the foot is below the hand.
      if (holding) this.glass(ctx, { x: hand.x - 0.08 * n * s, y: hand.y + 0.08 * c * s }, s, drink.drink, drink.level, tilt);
      if (onCue) {
        // Butt by their foot.
        const low = stride !== undefined ? 0.08 : 0;
        const x = hand.x - base.x;
        line(ctx, { x: base.x + x, y: base.y - (low + 0.02) * s }, { x: base.x + x, y: base.y - (low + 0.6) * s }, '#4a2f22', 0.03 * s);
        line(ctx, { x: base.x + x, y: base.y - (low + 0.6) * s }, { x: base.x + x, y: base.y - (low + 1.45) * s }, '#c9a873', 0.02 * s);
      }
      line(ctx, from, elbow, p.shirt, 0.09 * s);
      if (chalking) ellipse(ctx, hand.x, hand.y, 0.03 * s, 0.03 * s, '#3f8fd0');
      line(ctx, elbow, hand, skin, 0.07 * s);
      if (slot && paying!.coin) this.coin(ctx, hand, s);
    };
    // The far arm goes behind them.
    if (side) drawArm(-1);
    poly(ctx, [at(-half * 0.8, hip - 0.04), at(half * 0.8, hip - 0.04), at(half + lean, shoulder - 0.04), at(half * 0.6 + lean, shoulder + 0.03), at(-half * 0.6 + lean, shoulder + 0.03), at(-half + lean, shoulder - 0.04)], p.shirt, p.shirt, 0.03 * s);
    line(ctx, at(lean, shoulder), at(headX, shoulder + 0.1), skin, 0.09 * s);
    const nod = -0.05 * sink;
    const head = at(headX + (side ? dir * 0.04 * sink : 0), shoulder + 0.2 + nod);
    if (p.cut === 'long') this.longHair(ctx, head, s, side ? dir : 0, hair);
    ellipse(ctx, head.x, head.y, 0.105 * s, 0.13 * s, p.face === 'back' ? hair : skin);
    if (p.face !== 'back') {
      this.hair(ctx, head, s, side ? dir : 0, p);
      const glum = how === 'nothing' && p.fan !== undefined && p.fan !== this.winner;
      const mood: Mood = react < 0.3 ? 'calm' : joy ? 'joy' : how === 'clap' ? 'smile' : how === 'despair' ? 'shock' : how === 'slump' || glum ? 'glum' : 'calm';
      this.face(ctx, head, s, side ? dir : 0, mood, p, skin);
    }

    if (!atTable) drawArm(1);
    if (!side) drawArm(-1);
    return () => drawArm(1);
  }
}
