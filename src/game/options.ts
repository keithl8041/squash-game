import type { Scoring } from './match';

/** Player preferences from the settings screen, saved in the browser. */
export interface Options {
  /** 0..10 */
  volume: number;
  /** Where-it-lands ring: per ball level, always, or never. */
  landing: 'auto' | 'always' | 'off';
  /** Help for human players (bigger hitting zone, slide to the ball): per ball level, or off. */
  assist: 'auto' | 'off';
  /** What picks a rally shot's direction: the keys held, or when you swing (`timing.ts`). */
  shotControl: 'direction' | 'timing';
  /** Games needed to win the match: 1 = one game, 2 = best of 3, 3 = best of 5. */
  gamesToWin: 1 | 2 | 3;
  scoring: Scoring;
  /** A knock-up and a racquet spin before a match. */
  warmUp: boolean;
  /** Who you hear: the referee's calls and the marker's score, just the calls, or neither. */
  marker: 'score' | 'calls' | 'off';
  /** The court lights: on a coin meter, or just on. */
  lights: 'meter' | 'on';
  /** How people and the court are drawn. */
  graphics: 'real' | 'classic';
}

export const DEFAULT_OPTIONS: Readonly<Options> = { volume: 8, landing: 'auto', assist: 'auto', shotControl: 'timing', gamesToWin: 1, scoring: 'par', warmUp: true, marker: 'score', lights: 'meter', graphics: 'real' };

export interface OptionRow<K extends keyof Options = keyof Options> {
  key: K;
  label: string;
  values: readonly { value: Options[K]; label: string }[];
  help: string;
}

const VOLUMES = Array.from({ length: 11 }, (_, v) => ({ value: v, label: v === 0 ? 'off' : `${v * 10}%` }));

export const OPTION_ROWS: readonly OptionRow[] = [
  { key: 'volume', label: 'Volume', values: VOLUMES, help: '0 (zero) mutes and unmutes at any time.' },
  {
    key: 'landing',
    label: 'Landing ring',
    values: [
      { value: 'auto', label: 'By ball' },
      { value: 'always', label: 'Always' },
      { value: 'off', label: 'Off' },
    ],
    help: 'The ring on the floor where the ball will land. By ball: every shot on blue and red, lobs on yellow, none on double yellow.',
  },
  {
    key: 'assist',
    label: 'Assist',
    values: [
      { value: 'auto', label: 'By ball' },
      { value: 'off', label: 'Off' },
    ],
    help: 'Easier balls give you a bigger hitting zone and a slide toward the ball. Off: no help, on any ball (the CPU keeps its own).',
  },
  {
    key: 'shotControl',
    label: 'Shot control',
    values: [
      { value: 'timing', label: 'Timing' },
      { value: 'direction', label: 'Direction' },
    ],
    help: 'Timing: when you swing picks the shot. Early = cross-court, on time = straight, late = boast; forward + hard = kill, back + soft = lob; keep hard held under a high ball for a power kill. Direction: hold a direction as you hit instead.',
  },
  {
    key: 'gamesToWin',
    label: 'Match',
    values: [
      { value: 1, label: 'One game' },
      { value: 2, label: 'Best of 3' },
      { value: 3, label: 'Best of 5' },
    ],
    help: 'How many games a match lasts.',
  },
  {
    key: 'scoring',
    label: 'Scoring',
    values: [
      { value: 'par', label: 'Point-a-rally to 11' },
      { value: 'english', label: 'English to 9' },
    ],
    help: 'Point-a-rally: every rally scores, win by 2. English (hand-in, hand-out): only the server scores; at 8-all, play to 10.',
  },
  {
    key: 'warmUp',
    label: 'Warm-up',
    values: [
      { value: true, label: 'On' },
      { value: false, label: 'Off' },
    ],
    help: 'On: 45 seconds of hitting to warm the ball, then a racquet spin for the serve. ENTER skips it. Off: straight in with a cold ball.',
  },
  {
    key: 'marker',
    label: 'Marker',
    values: [
      { value: 'score', label: 'Calls and score' },
      { value: 'calls', label: 'Calls only' },
      { value: 'off', label: 'Off' },
    ],
    help: 'The voice at the back of the court. Calls and score: "Not up. Hand out, three-four." Off: just the sound of the squash.',
  },
  {
    key: 'lights',
    label: 'Court lights',
    values: [
      { value: 'meter', label: 'Coin meter' },
      { value: 'on', label: 'Always on' },
    ],
    help: 'Coin meter: they dim when the time runs out, and whoever loses that rally pays to bring them back. L puts a coin in early. Not online.',
  },
  {
    key: 'graphics',
    label: 'Graphics',
    values: [
      { value: 'real', label: 'Realistic' },
      { value: 'classic', label: 'Classic' },
    ],
    help: 'Realistic: players in 3D, with proper light and shadow. Classic: the flat figures. Try Classic if the game runs slowly.',
  },
];

/** The next (or previous) value of an option. */
export function cycle<K extends keyof Options>(o: Options, row: OptionRow<K>, dir: 1 | -1): Options {
  const i = row.values.findIndex((v) => v.value === o[row.key]);
  const n = row.values.length;
  // Volume stops at the ends; the rest wrap round.
  const j = row.key === 'volume' ? Math.max(0, Math.min(n - 1, i + dir)) : (i + dir + n) % n;
  return { ...o, [row.key]: row.values[j].value };
}

const KEY = 'backToTheT.options';

/** Saved options, with defaults for anything missing or invalid (or storage blocked). */
export function loadOptions(): Options {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Options>;
    const o: Options = { ...DEFAULT_OPTIONS };
    for (const row of OPTION_ROWS) {
      const v = saved[row.key];
      if (row.values.some((x) => x.value === v)) (o as unknown as Record<string, unknown>)[row.key] = v;
    }
    return o;
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

export function saveOptions(o: Options): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    // Options just won't persist.
  }
}
