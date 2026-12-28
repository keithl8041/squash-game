import type { SoundEngine } from '../audio/engine';
import type { Input } from '../engine/input';
import type { InputDevice } from '../game/controls';
import type { Options } from '../game/options';

/** 'tutorial' isn't on the setup screen: the title starts it. */
export type GameMode = '1p' | 'ladder' | 'box' | '2p' | 'online' | 'drills' | 'tutorial';

export interface Settings {
  mode: GameMode;
  ballIndex: number;
  /** Club ladder opponent (index into LADDER). */
  rung: number;
  /** Box league opponent (a member's short name); whoever's next if there's none, or you've played them. */
  box?: string;
  /** Coaching drill (index into DRILLS). */
  drill: number;
  /** One-off match: the club member who took you up on a challenge (a place on the ladder), if any. */
  member?: number;
  /** One-off match: who you've asked to play (a short name in GUESTS); whoever's about if left out. */
  guest?: string;
  /** What each player plays with. Single-player modes and online use player 1's. */
  devices: [InputDevice, InputDevice];
  /** Picked on the setup screen; until then player 1 follows the last input used (`followLastUsed`). */
  devicesChosen?: boolean;
  /** Each player's handedness (H on their setup card). */
  lefty: [boolean, boolean];
}

export interface Scene {
  /** Fingers play now: thumb controls are up (a match that isn't paused). */
  readonly touchPlay?: boolean;
  update(dt: number): void;
  render(ctx: CanvasRenderingContext2D, alpha: number): void;
}

export interface App {
  input: Input;
  sound: SoundEngine;
  settings: Settings;
  /** Saved preferences (settings screen). */
  options: Options;
  /** Fixed random seed for matches (tests); otherwise each match is seeded from the clock. */
  seed?: number;
  /** Go full screen when the finger lifts (browsers only allow it then); undefined if this one can't. */
  fullscreen?: () => void;
  go(scene: Scene): void;
}

export const CONFIRM_KEYS = ['Enter', 'Space', 'NumpadEnter', 'PadA', 'PadStart', 'Tap'];
export const BACK_KEYS = ['Escape', 'PadB'];
export const UP_KEYS = ['ArrowUp', 'KeyW', 'PadUp'];
export const DOWN_KEYS = ['ArrowDown', 'KeyS', 'PadDown'];
export const LEFT_KEYS = ['ArrowLeft', 'KeyA', 'PadLeft'];
export const RIGHT_KEYS = ['ArrowRight', 'KeyD', 'PadRight'];

export const PLAYER_COLORS = ['#3d8bff', '#ff7a2f'] as const;
