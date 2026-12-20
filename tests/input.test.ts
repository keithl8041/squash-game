import { describe, expect, it } from 'vitest';
import { Input, type PadState } from '../src/engine/input';
import { BINDINGS, readIntent } from '../src/game/controls';

const target = { addEventListener() {} };
function pad(pressed: number[] = [], axes: number[] = [0, 0]): PadState {
  return { buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })), axes };
}

describe('gamepads', () => {
  it('first connected pad drives player 1, second player 2', () => {
    const input = new Input(target);
    input.pollPads([null, pad([0]), pad([1])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(true);
    expect(readIntent(input, BINDINGS[1]).soft).toBe(true);
    expect(readIntent(input, BINDINGS[1]).hard).toBe(false);
  });

  it('a button press registers once, not every step it is held', () => {
    const input = new Input(target);
    input.pollPads([pad([0])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(true);
    input.endStep();
    input.pollPads([pad([0])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(false);
    input.endStep();
    input.pollPads([pad()]);
    input.pollPads([pad([0])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(true);
  });

  it('both shot buttons at once is a dive', () => {
    const input = new Input(target);
    input.pollPads([pad([0, 1])]);
    const i = readIntent(input, BINDINGS[0]);
    expect(i.hard && i.soft).toBe(true);
  });

  it('the stick is analog with a deadzone; the d-pad is digital', () => {
    const input = new Input(target);
    input.pollPads([pad([], [0.1, -0.1])]);
    expect(readIntent(input, BINDINGS[0])).toMatchObject({ mx: 0, mz: 0 });
    input.pollPads([pad([], [0.6, 0])]);
    const half = readIntent(input, BINDINGS[0]).mx;
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    input.pollPads([pad([], [0, 1])]);
    expect(readIntent(input, BINDINGS[0]).mz).toBeCloseTo(1);
    input.pollPads([pad([14])]);
    expect(readIntent(input, BINDINGS[0]).mx).toBe(-1);
  });

  it('any pad works the menus', () => {
    const input = new Input(target);
    input.pollPads([pad(), pad([0], [0, -0.9])]);
    expect(input.wasPressed('PadA')).toBe(true);
    expect(input.wasPressed('PadUp')).toBe(true);
    expect(input.wasPressed('PadDown')).toBe(false);
  });

  it('unplugging clears the slot', () => {
    const input = new Input(target);
    input.pollPads([pad([12])]);
    expect(input.padConnected(0)).toBe(true);
    input.pollPads([]);
    expect(input.padConnected(0)).toBe(false);
    expect(readIntent(input, BINDINGS[0]).mz).toBe(0);
  });
});
