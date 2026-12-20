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
  /** Shot buttons still held down (disguise: the swing waits for the release). */
  hold?: { hard: boolean; soft: boolean };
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
  /** Gamepad slot for this player (first connected pad is 0; -1 = none). See `bindingsFor`. */
  pad: number;
}

export const BINDINGS: readonly [Bindings, Bindings] = [
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', hard: ['Comma'], soft: ['Period'], pad: 0 },
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', hard: ['Digit1', 'KeyF'], soft: ['Digit2', 'KeyG'], pad: 1 },
];

/**
 * A player's bindings with their gamepad slot for the current setup. Against
 * the CPU the pad is player 1's. In a 2-player game with one pad, the pad goes
 * to player 2 and player 1 keeps the arrow keys; with two pads, one each.
 */
export function bindingsFor(player: 0 | 1, input: Input, twoPlayer: boolean): Bindings {
  const pads = input.padCount();
  const pad = !twoPlayer ? (player === 0 ? 0 : -1) : pads >= 2 ? player : player === 1 ? 0 : -1;
  return { ...BINDINGS[player], pad };
}

export function readIntent(input: Input, b: Bindings): PlayerIntent {
  const pad = `Pad${b.pad}`;
  const held = (key: string, dpad: string) => input.isDown(key) || input.isDown(pad + dpad);
  const axis = (neg: boolean, pos: boolean) => (pos ? 1 : 0) - (neg ? 1 : 0);
  let mx = axis(held(b.left, 'Left'), held(b.right, 'Right'));
  let mz = axis(held(b.up, 'Up'), held(b.down, 'Down'));
  // The stick wins when it's pushed (it's analog: a gentle push walks).
  const stick = input.padStick(b.pad);
  if (stick && (stick.x !== 0 || stick.y !== 0)) {
    mx = stick.x;
    mz = stick.y;
  }
  return {
    mx,
    mz,
    hard: b.hard.some((k) => input.wasPressed(k)) || input.wasPressed(`${pad}Hard`),
    soft: b.soft.some((k) => input.wasPressed(k)) || input.wasPressed(`${pad}Soft`),
    hold: {
      hard: b.hard.some((k) => input.isDown(k)) || input.isDown(`${pad}Hard`),
      soft: b.soft.some((k) => input.isDown(k)) || input.isDown(`${pad}Soft`),
    },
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
