import { mulberry32, type Rng } from '../engine/math';
import { COURT, T_RADIUS, distToT } from './court';
import type { AimSpec } from './shots';
import type { MatchSim, SimEvent } from './sim';

export type DrillId = 'length' | 'drop' | 'volley' | 'ghost';
type StrikeEvent = Extract<SimEvent, { type: 'strike' }>;

export interface DrillDef {
  id: DrillId;
  name: string;
  blurb: string;
  /** How to play it, shown on the setup screen. */
  how: string[];
  /** Score direction: points (higher is better) or time (lower is better). */
  scoring: 'points' | 'time';
}

export const DRILLS: readonly DrillDef[] = [
  {
    id: 'length',
    name: 'Length & Recover',
    blurb: 'Drive to a good length, then get back to the T.',
    how: [
      'The feeder sends 10 balls into the back corners.',
      '+1 for a drive that bounces behind the service box.',
      '+1 for being back on the T within 2 s of hitting.',
    ],
    scoring: 'points',
  },
  {
    id: 'drop',
    name: 'Drop & Recover',
    blurb: 'Move up, play it short, get back to the T.',
    how: [
      'The feeder sends 10 balls to the front.',
      '+1 for a soft shot that bounces in front of 3 m.',
      '+1 for being back on the T within 2 s of hitting.',
    ],
    scoring: 'points',
  },
  {
    id: 'volley',
    name: 'Volley & Recover',
    blurb: 'Stay on the T and cut it off before it bounces.',
    how: [
      'The feeder sends 10 balls over the T at volley height.',
      '+1 for taking it before the bounce and getting it to the front wall.',
      '+1 for being back on the T within 2 s of hitting.',
    ],
    scoring: 'points',
  },
  {
    id: 'ghost',
    name: 'Ghosting',
    blurb: 'No ball. Touch each corner, back to the T, fast.',
    how: [
      'A target lights up in a corner or at the side.',
      'Run to it, then back to the T for the next one.',
      '12 targets against the clock.',
    ],
    scoring: 'time',
  },
];

export const DRILL_CONFIG = {
  reps: 10,
  ghostReps: 12,
  /** Back on the T within this long of hitting counts as recovered. */
  recoverTime: 2.0,
  /** Next feed comes this long after the rep is decided. */
  feedAfterRecover: 0.5,
  /** A rep never waits longer than this after the shot. */
  repTimeout: 4,
  /** First feed, and the gap after a missed ball. */
  firstFeed: 1.2,
  missGap: 1.0,
  /** Good length: first bounce behind the service box. */
  lengthZ: COURT.shortLineZ + COURT.boxSize,
  /** Good drop: first bounce in front of this. */
  dropZ: 3.0,
  ghostTouch: 0.5,
} as const;

const W = COURT.width;

/** A ball drill's rules: where the feed goes, what counts as the right shot, and where it should land. */
interface BallDrill {
  /** Floor guide: the target band (z from front..back). */
  zone: { z: number; z2: number } | null;
  /** The shot itself is wrong (message), or null. */
  wrongShot(ev: StrikeEvent): string | null;
  landedWell(z: number): boolean;
  good: string;
  bad: string;
  /** Feed: from (x, z), aimed by the spec; `side` mirrors for the right-hand side. */
  feed(side: (d: number) => number, rng: Rng): { spec: AimSpec; x: number; z: number };
}

const BALL_DRILLS: Record<Exclude<DrillId, 'ghost'>, BallDrill> = {
  length: {
    zone: { z: COURT.shortLineZ + COURT.boxSize, z2: COURT.length },
    wrongShot: (ev) => (ev.kind === 'drive' || ev.kind === 'crossDrive' ? null : 'PLAY A DRIVE'),
    landedWell: (z) => z >= DRILL_CONFIG.lengthZ,
    good: 'GOOD LENGTH +1',
    bad: 'TOO SHORT',
    // From the front of the court: a drive into a back corner, off the wall enough to play.
    feed: (side, rng) => ({ spec: { kind: 'aim', xLand: side(1.1), zLand: 7.4, ty: 2.1, err: 0.1 }, x: side(2.0), z: 3.4 + rng() * 0.5 }),
  },
  drop: {
    zone: { z: 0, z2: DRILL_CONFIG.dropZ },
    wrongShot: (ev) => (ev.kind === 'drop' || ev.kind === 'crossDrop' ? null : 'PLAY A DROP'),
    landedWell: (z) => z <= DRILL_CONFIG.dropZ,
    good: 'NICE DROP +1',
    bad: 'TOO DEEP',
    // From behind the player: a soft ball into a front corner.
    feed: (side, rng) => ({ spec: { kind: 'aim', xLand: side(1.0), zLand: 1.6, ty: 1.0, err: 0.08 }, x: side(2.2), z: 7.6 + rng() * 0.6 }),
  },
  volley: {
    zone: null,
    wrongShot: (ev) => (ev.volley ? null : 'VOLLEY IT!'),
    landedWell: () => true,
    good: 'VOLLEY +1',
    bad: '',
    // From the front: a firm ball that comes back over the T at about chest height.
    feed: (side, rng) => ({ spec: { kind: 'aim', xLand: side(2.3), zLand: 8.6, ty: 1.7 + rng() * 0.15, err: 0.06 }, x: side(2.7), z: 3.0 }),
  },
};

const GHOST_SPOTS = [
  { x: 0.9, z: 1.3 },
  { x: W - 0.9, z: 1.3 },
  { x: 0.6, z: 5.2 },
  { x: W - 0.6, z: 5.2 },
  { x: 0.9, z: 8.8 },
  { x: W - 0.9, z: 8.8 },
];

export interface DrillTarget {
  x: number;
  z: number;
  kind: 'zone' | 'spot';
  /** Zone: z range on the floor (front..back), full width. */
  z2?: number;
}

/** A floating message for the scene to show (e.g. "GOOD LENGTH +1"). */
export interface DrillCallout {
  text: string;
  good: boolean;
}

type RepPhase = 'waiting' | 'incoming' | 'struck' | 'done';

/**
 * Runs one drill on a practice MatchSim. DOM-free: the scene feeds it the
 * sim's events and draws what it reports.
 */
export class DrillRunner {
  /** Ball drills: shotPoints + recoverPoints. Ghosting: the time taken. */
  score = 0;
  shotPoints = 0;
  recoverPoints = 0;
  time = 0;
  rep = 0;
  done = false;
  callouts: DrillCallout[] = [];
  private phase: RepPhase = 'waiting';
  private timer: number = DRILL_CONFIG.firstFeed;
  /** Time since the player's shot in this rep. */
  private sinceShot = 0;
  private recovered = false;
  private shotJudged = false;
  private frontSeen = false;
  private rng: Rng;
  /** Ghosting: the current target and whether it's been touched (heading back to the T). */
  private ghost: { x: number; z: number } | null = null;
  private touched = false;
  private lastSpot = -1;

  constructor(
    readonly def: DrillDef,
    private sim: MatchSim,
    seed = 1,
  ) {
    this.rng = mulberry32(seed);
    sim.practice = true;
    sim.warmUp();
    const p = sim.players[0];
    p.place(COURT.width / 2, COURT.shortLineZ + 0.3);
    sim.players[1].place(COURT.width - 0.3, COURT.length - 0.3);
    sim.noBall();
    if (def.id === 'ghost') this.nextGhost();
  }

  get reps(): number {
    return this.def.id === 'ghost' ? DRILL_CONFIG.ghostReps : DRILL_CONFIG.reps;
  }

  get maxScore(): number {
    return this.def.id === 'ghost' ? 0 : this.reps * 2;
  }

  /** Where to draw guides: the target zone for the shot, or the ghosting spot. */
  targets(): DrillTarget[] {
    if (this.done) return [];
    if (this.def.id === 'ghost') return this.ghost && !this.touched ? [{ ...this.ghost, kind: 'spot' }] : [];
    const zone = BALL_DRILLS[this.def.id].zone;
    return zone ? [{ x: 0, z: zone.z, z2: zone.z2, kind: 'zone' }] : [];
  }

  /** The player should be heading back to the T now. */
  wantsT(): boolean {
    if (this.def.id === 'ghost') return this.touched;
    return this.phase === 'struck' && !this.recovered;
  }

  onEvent(ev: SimEvent): void {
    if (this.def.id === 'ghost' || this.done) return;
    const rules = BALL_DRILLS[this.def.id];
    if (ev.type === 'strike' && ev.player === 0 && this.phase === 'incoming') {
      this.phase = 'struck';
      this.sinceShot = 0;
      this.recovered = false;
      this.shotJudged = false;
      this.frontSeen = false;
      const wrong = rules.wrongShot(ev);
      if (wrong) this.judge(false, wrong);
    } else if (ev.type === 'ball' && this.phase === 'struck' && !this.shotJudged) {
      if (ev.e.surface === 'front') this.frontSeen = true;
      else if (ev.e.surface === 'floor' && this.frontSeen) {
        const ok = rules.landedWell(ev.e.z);
        this.judge(ok, ok ? rules.good : rules.bad);
      }
    } else if (ev.type === 'rallyEnd') {
      if (this.phase === 'incoming') {
        // Never got to it.
        this.callouts.push({ text: 'MISSED', good: false });
        this.endRep(DRILL_CONFIG.missGap);
      } else if (this.phase === 'struck' && !this.shotJudged && ev.result.loser === 0) {
        this.judge(false, ev.result.call);
      }
    }
  }

  private judge(ok: boolean, text: string): void {
    this.shotJudged = true;
    if (ok) this.shotPoints++;
    this.score = this.shotPoints + this.recoverPoints;
    this.callouts.push({ text, good: ok });
  }

  update(dt: number): void {
    if (this.done) return;
    this.time += dt;
    const p = this.sim.players[0];
    if (this.def.id === 'ghost') {
      this.updateGhost();
      return;
    }
    if (this.phase === 'waiting') {
      this.timer -= dt;
      if (this.timer <= 0) this.feed();
    } else if (this.phase === 'struck') {
      this.sinceShot += dt;
      const inTime = this.sinceShot <= DRILL_CONFIG.recoverTime;
      if (!this.recovered && inTime && distToT(p.x, p.z) <= T_RADIUS) {
        this.recovered = true;
        this.recoverPoints++;
        this.score = this.shotPoints + this.recoverPoints;
        this.callouts.push({ text: 'BACK ON THE T +1', good: true });
      }
      // The rep is decided once the shot has landed and the recovery is in (or too late),
      // so a quick recovery never cuts off the shot still in flight.
      const recoveryDone = this.recovered || !inTime;
      if ((this.shotJudged && recoveryDone) || this.sinceShot >= DRILL_CONFIG.repTimeout) {
        if (!this.recovered) this.callouts.push({ text: 'TOO SLOW BACK', good: false });
        this.endRep(DRILL_CONFIG.feedAfterRecover);
      }
    }
  }

  private endRep(gap: number): void {
    this.rep++;
    if (this.rep >= this.reps) {
      this.phase = 'done';
      this.done = true;
      return;
    }
    this.phase = 'waiting';
    this.timer = gap;
  }

  private feed(): void {
    if (this.def.id === 'ghost') return;
    const left = this.rng() < 0.5;
    const f = BALL_DRILLS[this.def.id].feed((d) => (left ? d : W - d), this.rng);
    this.sim.feed(f.spec, f.x, f.z);
    this.phase = 'incoming';
  }

  private updateGhost(): void {
    const p = this.sim.players[0];
    if (!this.ghost) return;
    if (!this.touched) {
      if (Math.hypot(p.x - this.ghost.x, p.z - this.ghost.z) <= DRILL_CONFIG.ghostTouch) {
        this.touched = true;
        // A shadow swing at the target.
        p.startSwing(this.ghost.z < 3 ? 'drop' : 'drive', this.ghost.x >= p.x ? 1 : -1, 0.8);
        this.callouts.push({ text: `${this.rep + 1} / ${this.reps}`, good: true });
      }
    } else if (distToT(p.x, p.z) <= T_RADIUS) {
      this.rep++;
      this.touched = false;
      if (this.rep >= this.reps) {
        this.done = true;
        this.ghost = null;
        this.score = this.time;
      } else this.nextGhost();
    }
  }

  private nextGhost(): void {
    let i = Math.floor(this.rng() * GHOST_SPOTS.length);
    if (i === this.lastSpot) i = (i + 1 + Math.floor(this.rng() * (GHOST_SPOTS.length - 1))) % GHOST_SPOTS.length;
    this.lastSpot = i;
    this.ghost = GHOST_SPOTS[i];
  }
}

/** Best result per drill (points: highest; ghosting: fastest time). */
export type DrillBests = Partial<Record<DrillId, number>>;

const KEY = 'backToTheT.drills';

export function loadBests(): DrillBests {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return typeof v === 'object' && v ? v : {};
  } catch {
    return {};
  }
}

/** Records a result; returns true if it's a new best. */
export function recordBest(bests: DrillBests, def: DrillDef, score: number): boolean {
  const prev = bests[def.id];
  const better = prev === undefined || (def.scoring === 'points' ? score > prev : score < prev);
  if (better) bests[def.id] = score;
  try {
    localStorage.setItem(KEY, JSON.stringify(bests));
  } catch {
    // Bests just won't persist.
  }
  return better;
}

export function formatScore(def: DrillDef, score: number, max: number): string {
  return def.scoring === 'time' ? `${score.toFixed(1)} s` : `${score} / ${max}`;
}
