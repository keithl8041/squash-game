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
  hard: string;
  soft: string;
}

export const BINDINGS: readonly [Bindings, Bindings] = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', hard: 'KeyF', soft: 'KeyG' },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', hard: 'KeyK', soft: 'KeyL' },
];

export function readIntent(input: Input, b: Bindings): PlayerIntent {
  const axis = (neg: string, pos: string) => (input.isDown(pos) ? 1 : 0) - (input.isDown(neg) ? 1 : 0);
  return {
    mx: axis(b.left, b.right),
    mz: axis(b.up, b.down),
    hard: input.wasPressed(b.hard),
    soft: input.wasPressed(b.soft),
  };
}

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

export function keyLabel(code: string): string {
  if (ARROWS[code]) return ARROWS[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}
