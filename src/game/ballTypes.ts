export interface CpuSkill {
  /** Seconds before reacting to the opponent's shot. */
  reaction: number;
  /** Multiplier on shot aim error (1 = same as a human with average timing). */
  aimError: number;
  /** Multiplier on max running speed. */
  speed: number;
  /** Random extra delay (s) before pressing a shot. */
  pressJitter: number;
  /** 0..1 how tactically the CPU picks shots. */
  shotSense: number;
  /** 0..1 chance of reading the opponent's backswing and moving early. */
  read: number;
  /** How early (s) it commits its shot before the ball arrives (default 0.28). */
  pressLead?: number;
  /** Misjudging where to stand (m, s.d.); corrected as the ball gets close. */
  posError?: number;
  /** 0..1 chance of disguising a drop: show a drive, hold, switch at the last moment. */
  disguise?: number;
}

/**
 * How much the court coaches you in a match. Each level drops some:
 * 3 everything; 2 no arrow back to the T and no serve target; 1 no serve meter
 * (just a word on your timing), the T only faintly ringed, the box shown only
 * when you've strayed out of it; 0 none at all.
 */
export type GuideLevel = 0 | 1 | 2 | 3;

export type BallId = 'blue' | 'red' | 'yellow' | 'double';

export interface BallType {
  id: BallId;
  name: string;
  dotColor: string;
  dots: number;
  floorRestitution: number;
  /** Global time-scale for the ball: launch speeds × speed, gravity × speed², drag × speed. */
  speed: number;
  blurb: string;
  /** 0..1 strength of the floor marker showing where a high ball will land. */
  landingHint: number;
  /** On-court guides for the T and the serve. */
  guides: GuideLevel;
  /** 0..1 forgiveness for both players: bigger hitting zone, slide to the ball on a committed shot. */
  assist: number;
  /** Floor bounce lost while the ball is cold; it warms up over the first rallies (`floorRestitution` is the warm value). */
  cold: number;
  cpu: CpuSkill;
}

export const BALL_TYPES: readonly BallType[] = [
  {
    id: 'blue',
    name: 'Blue Dot',
    dotColor: '#3a8dff',
    dots: 1,
    floorRestitution: 0.62,
    speed: 0.85,
    blurb: 'Big bounce, lots of time. Learn to live on the T.',
    landingHint: 1,
    guides: 3,
    assist: 1,
    cold: 0.02,
    cpu: { reaction: 0.28, aimError: 3.4, speed: 0.76, pressJitter: 0.08, shotSense: 0.15, read: 0, posError: 0.8 },
  },
  {
    id: 'red',
    name: 'Red Dot',
    dotColor: '#ff4a4a',
    dots: 1,
    floorRestitution: 0.52,
    speed: 0.92,
    blurb: 'A bit quicker. Start mixing drives and drops.',
    landingHint: 0.75,
    guides: 2,
    assist: 0.8,
    cold: 0.03,
    cpu: { reaction: 0.2, aimError: 2.6, speed: 0.86, pressJitter: 0.06, shotSense: 0.4, read: 0.3, posError: 0.62 },
  },
  {
    id: 'yellow',
    name: 'Yellow Dot',
    dotColor: '#ffd23a',
    dots: 1,
    floorRestitution: 0.42,
    speed: 1.0,
    blurb: 'Club standard. Loose shots get punished.',
    landingHint: 0.4,
    guides: 1,
    assist: 0.6,
    cold: 0.05,
    cpu: { reaction: 0.165, aimError: 1.9, speed: 0.9, pressJitter: 0.05, shotSense: 0.7, read: 0.5, posError: 0.55, disguise: 0.15 },
  },
  {
    id: 'double',
    name: 'Double Yellow',
    dotColor: '#ffd23a',
    dots: 2,
    floorRestitution: 0.33,
    speed: 1.08,
    blurb: 'Pro ball. Dies fast, and no guides: just squash.',
    landingHint: 0,
    guides: 0,
    assist: 0.4,
    cold: 0.07,
    cpu: { reaction: 0.12, aimError: 1.35, speed: 0.96, pressJitter: 0.035, shotSense: 0.9, read: 0.75, posError: 0.4, disguise: 0.3 },
  },
];
