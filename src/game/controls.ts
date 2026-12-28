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
  /** Plays with the on-screen stick and buttons. */
  touch?: boolean;
}

export const BINDINGS: readonly [Bindings, Bindings] = [
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', hard: ['Comma'], soft: ['Period'], pad: 0 },
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', hard: ['Digit1', 'KeyF'], soft: ['Digit2', 'KeyG'], pad: 1 },
];

/** What a player plays with: one of the two keyboard sets, a gamepad, or (player 1) the touch screen. */
export type InputDevice = 'arrows' | 'wasd' | 'pad' | 'touch';

/** The ones to choose from; touch comes on by itself when you touch the screen. */
export const INPUT_DEVICES: readonly InputDevice[] = ['arrows', 'wasd', 'pad'];

export const DEVICE_LABEL: Record<InputDevice, string> = {
  arrows: 'Keyboard: arrows',
  wasd: 'Keyboard: WASD',
  pad: 'Gamepad',
  touch: 'Touch screen',
};

/**
 * The keys and pad for a player on `device`. Only that device controls them:
 * a keyboard player ignores pads, a pad player ignores the keyboard.
 * `padSlot`: which gamepad (the first or second connected), for pad players.
 */
export function bindingsOf(device: InputDevice, padSlot = 0): Bindings {
  if (device === 'pad') return { up: '', down: '', left: '', right: '', hard: [], soft: [], pad: padSlot };
  if (device === 'touch') return { up: '', down: 'TouchDown', left: '', right: '', hard: ['TouchHard'], soft: ['TouchSoft'], pad: -1, touch: true };
  return { ...BINDINGS[device === 'arrows' ? 0 : 1], pad: -1 };
}

/**
 * Until a player picks an input on the setup screen, player 1 follows what
 * they last used: a pad button means the gamepad, one of their keys means
 * the keyboard. With two players, whatever's picked up second goes to the
 * other player instead (see `shareOut`). Returns the devices to use
 * (unchanged if nothing applies).
 */
export function followLastUsed(devices: [InputDevice, InputDevice], input: Input, twoPlayer = false): [InputDevice, InputDevice] {
  if (input.touch) return devices[0] === 'touch' ? devices : ['touch', devices[1]];
  if (twoPlayer && devices[0] !== 'touch') return shareOut(devices, input);
  const padUsed = input.pressedAny((c) => c.startsWith('Pad') && c !== 'PadBack');
  if (padUsed && devices[0] !== 'pad') return ['pad', devices[1] === 'pad' ? 'wasd' : devices[1]];
  const arrows = BINDINGS[0];
  const keysUsed = input.pressedAny((c) => [arrows.up, arrows.down, arrows.left, arrows.right, ...arrows.hard, ...arrows.soft].includes(c));
  if ((keysUsed && devices[0] === 'pad') || devices[0] === 'touch') return ['arrows', devices[1] === 'arrows' ? 'wasd' : devices[1]];
  return devices;
}

const usesKey = (b: Bindings, c: string) => [b.up, b.down, b.left, b.right, ...b.hard, ...b.soft].includes(c);

/**
 * Two players: one each. Nobody loses what they're holding because the other
 * one pressed something. A pad joins as player 2 if player 1 is on the
 * keyboard, and whoever's left on the keyboard gets the keys they reach for.
 */
function shareOut(devices: [InputDevice, InputDevice], input: Input): [InputDevice, InputDevice] {
  const pads = devices.filter((d) => d === 'pad').length;
  if (pads === 0) return input.pressedAny((c) => c.startsWith('Pad') && c !== 'PadBack') ? [devices[0], 'pad'] : devices;
  // A second pad takes over from the keyboard.
  if (pads === 1 && input.pressedAny((c) => c.startsWith('Pad1') && c !== 'Pad1Back')) return ['pad', 'pad'];
  // Two pads being used: leave them be, unless one's been unplugged.
  if (pads === 2 && input.padCount() > 1) return devices;
  const keys = input.pressedAny((c) => usesKey(BINDINGS[0], c)) ? 'arrows' : input.pressedAny((c) => usesKey(BINDINGS[1], c)) ? 'wasd' : null;
  const who = devices[0] === 'pad' ? 1 : 0;
  if (!keys || devices[who] === keys) return devices;
  return who === 0 ? [keys, devices[1]] : [devices[0], keys];
}

/** Gamepads go to the players who chose one, in order: the first pad to the first such player. */
export function padSlots(devices: readonly [InputDevice, InputDevice]): [number, number] {
  let n = 0;
  return devices.map((d) => (d === 'pad' ? n++ : -1)) as [number, number];
}

/** The next device for a player, skipping a keyboard set the other player already has. */
export function nextDevice(devices: readonly [InputDevice, InputDevice], player: 0 | 1, dir: 1 | -1, twoPlayer: boolean): InputDevice {
  const n = INPUT_DEVICES.length;
  let i = INPUT_DEVICES.indexOf(devices[player]);
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    const d = INPUT_DEVICES[i];
    if (!twoPlayer || d === 'pad' || d !== devices[1 - player]) return d;
  }
  return devices[player];
}

export function readIntent(input: Input, b: Bindings): PlayerIntent {
  const pad = `Pad${b.pad}`;
  const held = (key: string, dpad: string) => input.isDown(key) || input.isDown(pad + dpad);
  const axis = (neg: boolean, pos: boolean) => (pos ? 1 : 0) - (neg ? 1 : 0);
  let mx = axis(held(b.left, 'Left'), held(b.right, 'Right'));
  let mz = axis(held(b.up, 'Up'), held(b.down, 'Down'));
  // The stick wins when it's pushed (it's analog: a gentle push walks).
  const stick = b.touch ? input.controls.vector() : input.padStick(b.pad);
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

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: '<', Period: '>', TouchHard: 'HARD', TouchSoft: 'SOFT', TouchDown: '↓' };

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
