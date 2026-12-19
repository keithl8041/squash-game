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
}

export type BallId = 'blue' | 'red' | 'yellow' | 'double';

export interface BallType {
  id: BallId;
  name: string;
  dotColor: string;
  dots: number;
  floorRestitution: number;
  /** Global time-scale for the ball: launch speeds × speed, gravity × speed². */
  speed: number;
  blurb: string;
  /** 0..1 strength of the floor marker showing where a high ball will land. */
  landingHint: number;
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
    cpu: { reaction: 0.32, aimError: 3.4, speed: 0.78, pressJitter: 0.08, shotSense: 0.15, read: 0 },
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
    cpu: { reaction: 0.24, aimError: 2.6, speed: 0.86, pressJitter: 0.06, shotSense: 0.4, read: 0.3 },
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
    cpu: { reaction: 0.17, aimError: 1.8, speed: 0.93, pressJitter: 0.04, shotSense: 0.7, read: 0.6 },
  },
  {
    id: 'double',
    name: 'Double Yellow',
    dotColor: '#ffd23a',
    dots: 2,
    floorRestitution: 0.33,
    speed: 1.08,
    blurb: 'Pro ball. Dies fast — drops are deadly.',
    landingHint: 0,
    cpu: { reaction: 0.12, aimError: 1.2, speed: 1.0, pressJitter: 0.025, shotSense: 0.9, read: 0.85 },
  },
];
