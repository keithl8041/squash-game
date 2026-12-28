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

/** How a face differs from the standard one: each about -1..1, except `age` (0..1) and `brow` (how heavy; 1 is usual). */
export interface Face {
  jaw: number;
  chin: number;
  nose: number;
  nostrils: number;
  lips: number;
  cheeks: number;
  brow: number;
  age: number;
  /** Width of the whole head (1 = usual). */
  wide: number;
}
const face = (jaw: number, chin: number, nose: number, nostrils: number, lips: number, cheeks: number, brow: number, age: number, wide: number): Face => ({ jaw, chin, nose, nostrils, lips, cheeks, brow, age, wide });
export const FACES = {
  oval: face(-0.1, 0, 0, 0, 0, 0, 1, 0.15, 1),
  square: face(0.75, 0.3, 0.1, 0.3, -0.3, 0.1, 1.35, 0.25, 1.03),
  long: face(-0.35, 0.9, 0.7, -0.2, -0.2, -0.2, 1, 0.3, 0.95),
  round: face(0.5, -0.7, -0.5, 0.2, 0.3, 0.8, 0.85, 0, 1.06),
  sharp: face(-0.8, 0.4, 0.5, -0.5, -0.3, 0.7, 1.1, 0.15, 0.96),
  broad: face(0.45, 0, -0.2, 1, 0.9, 0.4, 1.2, 0.1, 1.04),
  soft: face(-0.45, -0.4, -0.5, -0.4, 0.7, 0.5, 0.65, 0, 0.99),
  weathered: face(0.15, 0.3, 0.9, 0.5, -0.8, -0.6, 1.3, 1, 0.99),
} satisfies Record<string, Face>;
export type FaceName = keyof typeof FACES;
export const FACE_NAMES = Object.keys(FACES) as FaceName[];

export interface Kit { shirt: string; shorts: string; shoes: string }

export interface Look {
  /** Whose face; picked from the rest of the look if left out, so it's always the same one. */
  face?: FaceName;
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
  /** Always plays in this, with their side's colour as the trim. Everyone else wears a shirt in that colour. */
  kit?: Kit;
}

const LEAN: Build = { shoulders: 0.97, waist: 0.95, hips: 0.97, limbs: 0.94 };
const SOLID: Build = { shoulders: 1.08, waist: 1.25, hips: 1.14, limbs: 1.1, belly: 0.45, jowl: 0.6 };
const STRONG: Build = { shoulders: 1.1, waist: 1.03, hips: 1, limbs: 1.08 };
const SLIGHT: Build = { shoulders: 0.85, waist: 0.84, hips: 1.02, limbs: 0.86 };
const CURVY: Build = { shoulders: 0.92, waist: 1, hips: 1.17, limbs: 0.98, bust: 0.8 };

export const BUILDS = { lean: LEAN, solid: SOLID, strong: STRONG, slight: SLIGHT, curvy: CURVY };

/** The two people playing: local players 1 and 2, or both ends of an online match. */
const PLAYERS: readonly [Look, Look] = [
  { skin: '#b87a50', hair: '#1d1512', style: 'curly', build: LEAN, face: 'oval' },
  { skin: '#f0c4a0', hair: '#a8482a', style: 'ponytail', build: SLIGHT, headband: '#ffffff', face: 'soft' },
];

/** Ladder opponents (by their short name) and the drill feeder are always the same person. */
const CAST: Readonly<Record<string, Look>> = {
  NEWBIE: { skin: '#f3cdb0', hair: '#d9a441', style: 'short', build: SOLID, headband: '#e8202f' },
  LOBBER: { skin: '#e9bd9a', hair: '#c9c6c2', style: 'bob', build: CURVY, glasses: true, face: 'weathered' },
  BOASTER: { skin: '#8a5636', hair: '#17110f', style: 'crop', build: STRONG, beard: true },
  RETRIEVER: { skin: '#a9714a', hair: '#1a1416', style: 'ponytail', build: SLIGHT, skirt: true },
  'SHOT-MAKER': { skin: '#5f3b28', hair: '#120d0c', style: 'afro', build: SLIGHT, headband: '#ffd23a' },
  GRINDER: { skin: '#efc3a2', hair: '#7a3b20', style: 'bald', build: SOLID, beard: true, face: 'square' },
  CAPTAIN: { skin: '#c68c5e', hair: '#8f8b88', style: 'short', build: LEAN, beard: true, glasses: true, face: 'weathered' },
  CHAMPION: { skin: '#6f4630', hair: '#140f0e', style: 'bun', build: STRONG, skirt: true },
  JUNIOR: { skin: '#e8b892', hair: '#5a3420', style: 'curly', build: SLIGHT, headband: '#5be49b', face: 'round' },
  VETERAN: { skin: '#ecc3a4', hair: '#dedbd6', style: 'bald', build: LEAN, headband: '#ffffff', face: 'weathered' },
  LEFTY: { skin: '#9a6544', hair: '#1b1412', style: 'bob', build: STRONG },
  ALEX: { skin: '#e2ab7c', hair: '#2b1d16', style: 'crop', build: STRONG, headband: '#ffffff', face: 'square', kit: { shirt: '#f1f3f5', shorts: '#17181d', shoes: '#2f8fe0' } },
  FEEDER: { skin: '#a86b45', hair: '#5d5957', style: 'crop', build: SOLID, glasses: true },
};

/** Club members who turn up for a one-off match. Even and odd places never meet themselves. */
export const MEMBERS: readonly Look[] = [
  { skin: '#5a3826', hair: '#15100e', style: 'crop', build: LEAN, face: 'sharp' },
  { skin: '#efc6a6', hair: '#e0b65c', style: 'ponytail', build: SLIGHT, skirt: true, face: 'soft' },
  { skin: '#e2ab7c', hair: '#19151a', style: 'bob', build: LEAN, face: 'oval' },
  { skin: '#f2cbb0', hair: '#b5532c', style: 'curly', build: STRONG, beard: true, face: 'square' },
  { skin: '#7d4e33', hair: '#1a1210', style: 'bun', build: CURVY, face: 'broad' },
  { skin: '#c98f62', hair: '#241914', style: 'short', build: SOLID, glasses: true, face: 'round' },
  { skin: '#93603f', hair: '#1c1412', style: 'afro', build: LEAN, headband: '#35e0ff', face: 'long' },
  { skin: '#ebbf9d', hair: '#8f8a86', style: 'bald', build: LEAN, glasses: true, face: 'weathered' },
];

/** A number for a look that never changes, to choose its details by. */
function mark(l: Look): number {
  let n = 7;
  for (const c of l.skin + l.hair + l.style) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n >>> 3;
}
export const faceOf = (l: Look): Face => FACES[l.face ?? FACE_NAMES[mark(l) % (FACE_NAMES.length - 1)]];
/** Eye colour. Fair people's vary. */
export function eyesOf(l: Look): string {
  const fair = parseInt(l.skin.slice(1, 3), 16) + parseInt(l.skin.slice(3, 5), 16) > 0x1a0;
  return (fair ? ['#5f7f9c', '#6b4a2c', '#66784f', '#7a8f9e', '#54361f'] : ['#4a2d18', '#38200f', '#5c3a1e'])[mark(l) % (fair ? 5 : 3)];
}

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
