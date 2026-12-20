import type { SoundEngine } from '../audio/engine';
import type { Input } from '../engine/input';

export type GameMode = '1p' | 'ladder' | '2p' | 'drills';

export interface Settings {
  mode: GameMode;
  ballIndex: number;
  /** Club ladder opponent (index into LADDER). */
  rung: number;
  /** Coaching drill (index into DRILLS). */
  drill: number;
}

export interface Scene {
  update(dt: number): void;
  render(ctx: CanvasRenderingContext2D, alpha: number): void;
}

export interface App {
  input: Input;
  sound: SoundEngine;
  settings: Settings;
  go(scene: Scene): void;
}

export const CONFIRM_KEYS = ['Enter', 'Space', 'NumpadEnter'];

export const PLAYER_COLORS = ['#3d8bff', '#ff7a2f'] as const;
