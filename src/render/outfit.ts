import type { Outfit } from '../game/player';
import { BUILDS, FACE_NAMES, type HairStyle, type Look } from './looks';
import { RACQUETS } from './racquet';

/** What you can pick for yourself, and where it's kept. Purely cosmetic. */

export const SKINS = ['#f3cdb0', '#f0c4a0', '#e2ab7c', '#c98f62', '#b87a50', '#8a5636', '#6f4630', '#4a2e20'] as const;
export const HAIRS = ['#1d1512', '#4a2c1c', '#7a4a28', '#a8482a', '#d9a441', '#efe0b0', '#8f8b88', '#e4e2de', '#e0569b', '#3f7fe0'] as const;
export const BANDS = [null, '#ffffff', '#e8202f', '#ffd23a', '#5be49b', '#35e0ff', '#1c1f2b'] as const;
const STYLES: readonly [HairStyle, string][] = [['short', 'Short'], ['crop', 'Cropped'], ['curly', 'Curly'], ['afro', 'Afro'], ['ponytail', 'Ponytail'], ['bun', 'Bun'], ['bob', 'Bob'], ['bald', 'Bald']];
const SHAPES: readonly [keyof typeof BUILDS, string][] = [['lean', 'Lean'], ['slight', 'Slight'], ['strong', 'Strong'], ['curvy', 'Curvy'], ['solid', 'Solid']];

export interface OutfitRow {
  key: keyof Outfit;
  label: string;
  /** Names, or colours to show as swatches (null = none). */
  names?: readonly string[];
  colors?: readonly (string | null)[];
}

const NO_YES = ['No', 'Yes'];
export const OUTFIT_ROWS: readonly OutfitRow[] = [
  { key: 'skin', label: 'Skin', colors: SKINS },
  { key: 'face', label: 'Face', names: FACE_NAMES.map((n) => n[0].toUpperCase() + n.slice(1)) },
  { key: 'style', label: 'Hair', names: STYLES.map((s) => s[1]) },
  { key: 'hair', label: 'Hair colour', colors: HAIRS },
  { key: 'build', label: 'Build', names: SHAPES.map((s) => s[1]) },
  { key: 'beard', label: 'Beard', names: NO_YES },
  { key: 'glasses', label: 'Glasses', names: NO_YES },
  { key: 'band', label: 'Headband', colors: BANDS },
  { key: 'skirt', label: 'Bottoms', names: ['Shorts', 'Skirt'] },
  { key: 'racquet', label: 'Racquet', colors: RACQUETS.map((r) => (r.frame === '#1c1f2b' ? r.accent : r.frame)) },
];
const choices = (r: OutfitRow) => (r.names ?? r.colors)!.length;

/** Players 1 and 2 as they've always looked. */
export const USUAL: readonly [Outfit, Outfit] = [
  { skin: 4, style: 2, hair: 0, build: 0, beard: 0, glasses: 0, band: 0, skirt: 0, racquet: 4, face: 0 },
  { skin: 1, style: 4, hair: 3, build: 1, beard: 0, glasses: 0, band: 1, skirt: 0, racquet: 7, face: 6 },
];

export function lookOf(o: Outfit, santa = false): Look {
  return {
    skin: SKINS[o.skin],
    face: FACE_NAMES[o.face],
    hair: HAIRS[o.hair],
    style: STYLES[o.style][0],
    build: BUILDS[SHAPES[o.build][0]],
    beard: o.beard === 1,
    glasses: o.glasses === 1,
    headband: BANDS[o.band] ?? undefined,
    skirt: o.skirt === 1,
    santa,
  };
}

export function change(o: Outfit, row: OutfitRow, dir: 1 | -1): Outfit {
  const n = choices(row);
  return { ...o, [row.key]: (o[row.key] + dir + n) % n };
}

export function surprise(rng: () => number = Math.random): Outfit {
  const o = { ...USUAL[0] };
  for (const r of OUTFIT_ROWS) o[r.key] = Math.floor(rng() * choices(r));
  // Mostly without the extras, or everyone ends up wearing the lot.
  if (rng() < 0.6) o.glasses = 0;
  if (rng() < 0.6) o.band = 0;
  if (rng() < 0.5) o.beard = 0;
  return o;
}

const KEY = 'backToTheT.looks';

/** What player 1 or 2 has picked, or null if they never have. */
export function loadOutfit(player: 0 | 1): Outfit | null {
  try {
    const saved = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown[])[player] as Partial<Outfit> | null | undefined;
    if (!saved) return null;
    const o = { ...USUAL[player] };
    for (const r of OUTFIT_ROWS) {
      const v = saved[r.key];
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < choices(r)) o[r.key] = v;
    }
    return o;
  } catch {
    return null;
  }
}

/** Null goes back to how they usually look. */
export function saveOutfit(player: 0 | 1, o: Outfit | null): void {
  try {
    const both = [loadOutfit(0), loadOutfit(1)];
    both[player] = o;
    localStorage.setItem(KEY, JSON.stringify(both));
  } catch {
    // It just won't be remembered.
  }
}
