/** Who the players are, to look at. Purely cosmetic: nothing here touches how anyone plays. */

export type HairStyle = 'short' | 'crop' | 'curly' | 'afro' | 'ponytail' | 'bun' | 'bob' | 'bald';

export interface Build {
  /** Trunk width at the shoulders, waist and hips, and limb thickness (1 = the base figure). */
  shoulders: number;
  waist: number;
  hips: number;
  limbs: number;
  /** The rest only shows on realistic people. Arms, if they don't match the legs. */
  arms?: number;
  /** 0..1 or so: a paunch, and a bust. */
  belly?: number;
  bust?: number;
  /** Full in the face (+1) or gaunt (-1). */
  jowl?: number;
}

export interface Look {
  skin: string;
  hair: string;
  style: HairStyle;
  build: Build;
  beard?: boolean;
  glasses?: boolean;
  /** Headband colour. */
  headband?: string;
  /** A Father Christmas hat. */
  santa?: boolean;
  /** A white skirt over the shorts. */
  skirt?: boolean;
}

const LEAN: Build = { shoulders: 0.97, waist: 0.95, hips: 0.97, limbs: 0.94 };
const SOLID: Build = { shoulders: 1.08, waist: 1.25, hips: 1.14, limbs: 1.1, belly: 0.45, jowl: 0.6 };
const STRONG: Build = { shoulders: 1.1, waist: 1.03, hips: 1, limbs: 1.08 };
const SLIGHT: Build = { shoulders: 0.85, waist: 0.84, hips: 1.02, limbs: 0.86 };
const CURVY: Build = { shoulders: 0.92, waist: 1, hips: 1.17, limbs: 0.98, bust: 0.8 };

export const BUILDS = { lean: LEAN, solid: SOLID, strong: STRONG, slight: SLIGHT, curvy: CURVY };

/** The two people playing: local players 1 and 2, or both ends of an online match. */
const PLAYERS: readonly [Look, Look] = [
  { skin: '#b87a50', hair: '#1d1512', style: 'curly', build: LEAN },
  { skin: '#f0c4a0', hair: '#a8482a', style: 'ponytail', build: SLIGHT, headband: '#ffffff' },
];

/** Ladder opponents (by their short name) and the drill feeder are always the same person. */
const CAST: Readonly<Record<string, Look>> = {
  NEWBIE: { skin: '#f3cdb0', hair: '#d9a441', style: 'short', build: SOLID, headband: '#e8202f' },
  LOBBER: { skin: '#e9bd9a', hair: '#c9c6c2', style: 'bob', build: CURVY, glasses: true },
  BOASTER: { skin: '#8a5636', hair: '#17110f', style: 'crop', build: STRONG, beard: true },
  RETRIEVER: { skin: '#a9714a', hair: '#1a1416', style: 'ponytail', build: SLIGHT, skirt: true },
  'SHOT-MAKER': { skin: '#5f3b28', hair: '#120d0c', style: 'afro', build: SLIGHT, headband: '#ffd23a' },
  GRINDER: { skin: '#efc3a2', hair: '#7a3b20', style: 'bald', build: SOLID, beard: true },
  CAPTAIN: { skin: '#c68c5e', hair: '#8f8b88', style: 'short', build: LEAN, beard: true, glasses: true },
  CHAMPION: { skin: '#6f4630', hair: '#140f0e', style: 'bun', build: STRONG, skirt: true },
  JUNIOR: { skin: '#e8b892', hair: '#5a3420', style: 'curly', build: SLIGHT, headband: '#5be49b' },
  VETERAN: { skin: '#ecc3a4', hair: '#dedbd6', style: 'bald', build: LEAN, headband: '#ffffff' },
  LEFTY: { skin: '#9a6544', hair: '#1b1412', style: 'bob', build: STRONG },
  FEEDER: { skin: '#a86b45', hair: '#5d5957', style: 'crop', build: SOLID, glasses: true },
};

/** Club members who turn up for a one-off match. Even and odd places never meet themselves. */
export const MEMBERS: readonly Look[] = [
  { skin: '#5a3826', hair: '#15100e', style: 'crop', build: LEAN },
  { skin: '#efc6a6', hair: '#e0b65c', style: 'ponytail', build: SLIGHT, skirt: true },
  { skin: '#e2ab7c', hair: '#19151a', style: 'bob', build: LEAN },
  { skin: '#f2cbb0', hair: '#b5532c', style: 'curly', build: STRONG, beard: true },
  { skin: '#7d4e33', hair: '#1a1210', style: 'bun', build: CURVY },
  { skin: '#c98f62', hair: '#241914', style: 'short', build: SOLID, glasses: true },
  { skin: '#93603f', hair: '#1c1412', style: 'afro', build: LEAN, headband: '#35e0ff' },
  { skin: '#ebbf9d', hair: '#8f8a86', style: 'bald', build: LEAN, glasses: true },
];

let visit = Math.floor(Math.random() * MEMBERS.length);

/** A new match: different members turn up to play the CPU's part. */
export function newOpponents(): void {
  visit++;
}

const hatted = (l: Look): Look => ({ ...l, santa: true });
const FESTIVE = hatted(PLAYERS[0]);
const FESTIVE_MEMBERS = MEMBERS.map(hatted);

/** Which member is playing the CPU's part this time. */
export const memberAt = (id: number) => (visit * 2 + id) % MEMBERS.length;

/** Player 1 wears a Christmas hat all December, and so does one of the title screen's CPUs. */
export const festive = (id: number, today = new Date()) => id % 2 === 0 && today.getMonth() === 11;

/** What this player looks like. Player 1 (and the first of the title screen's two CPUs) wears a Christmas hat all December. Online, both ends see the same two people whatever they're labelled. */
export function lookFor(name: string, id: number, today = new Date()): Look {
  if (Object.hasOwn(CAST, name)) return CAST[name];
  const hat = festive(id, today);
  if (name === 'CPU') return (hat ? FESTIVE_MEMBERS : MEMBERS)[memberAt(id)];
  // King of the Court has more than two people.
  if (id > 1) return (hat ? FESTIVE_MEMBERS : MEMBERS)[id % MEMBERS.length];
  return hat ? FESTIVE : PLAYERS[id];
}
