import type { Input } from '../engine/input';

/** What a player wants this step. Humans and the CPU both produce this. */
export interface PlayerIntent {
  /** -1 left .. 1 right */
  mx: number;
  /** -1 toward front wall .. 1 toward back wall */
  mz: number;
  hard: boolean;
  soft: boolean;
  /**
   * Shot direction, when it's chosen deliberately (the CPU). Humans leave it
   * out: their direction keys are also their running keys.
   */
  shotDir?: { mx: number; mz: number };
}

export const NO_INTENT: Readonly<PlayerIntent> = { mx: 0, mz: 0, hard: false, soft: false };

export interface Bindings {
  up: string;
  down: string;
  left: string;
  right: string;
  /** Shot keys: the first is the main one, the rest are alternatives. */
  hard: readonly string[];
  soft: readonly string[];
}

export const BINDINGS: readonly [Bindings, Bindings] = [
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', hard: ['Comma'], soft: ['Period'] },
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', hard: ['Digit1', 'KeyF'], soft: ['Digit2', 'KeyG'] },
];

export function readIntent(input: Input, b: Bindings): PlayerIntent {
  const axis = (neg: string, pos: string) => (input.isDown(pos) ? 1 : 0) - (input.isDown(neg) ? 1 : 0);
  return {
    mx: axis(b.left, b.right),
    mz: axis(b.up, b.down),
    hard: b.hard.some((k) => input.wasPressed(k)),
    soft: b.soft.some((k) => input.wasPressed(k)),
  };
}

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: '<', Period: '>' };

export function keyLabel(code: string): string {
  if (ARROWS[code]) return ARROWS[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

/** Every key for an action, e.g. "1 / F". */
export function keysLabel(codes: readonly string[]): string {
  return codes.map(keyLabel).join(' / ');
}

/** Both shot keys together, per hand: "1+2 / F+G". */
export function diveLabel(b: Bindings): string {
  return b.hard.map((h, i) => `${keyLabel(h)}+${keyLabel(b.soft[i] ?? b.soft[0])}`).join(' / ');
}
