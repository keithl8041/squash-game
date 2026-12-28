import { describe, expect, it } from 'vitest';
import { Input, type PadState } from '../src/engine/input';
import { BINDINGS, bindingsOf, followLastUsed, nextDevice, padSlots, readIntent } from '../src/game/controls';

const target = { addEventListener() {} };
function pad(pressed: number[] = [], axes: number[] = [0, 0]): PadState {
  return { buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })), axes };
}

describe('gamepads', () => {
  it('first connected pad drives player 1, second player 2', () => {
    const input = new Input(target);
    input.pollPads([null, pad([2]), pad([3])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(true);
    expect(readIntent(input, BINDINGS[1]).soft).toBe(true);
    expect(readIntent(input, BINDINGS[1]).hard).toBe(false);
  });

  it('a button press registers once, not every step it is held', () => {
    const input = new Input(target);
    input.pollPads([pad([2])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(true);
    input.endStep();
    input.pollPads([pad([2])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(false);
    input.endStep();
    input.pollPads([pad()]);
    input.pollPads([pad([2])]);
    expect(readIntent(input, BINDINGS[0]).hard).toBe(true);
  });

  it('both shot buttons at once is a dive', () => {
    const input = new Input(target);
    input.pollPads([pad([2, 3])]);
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

  it('A and B also play shots (hard and soft), as well as working the menus', () => {
    const input = new Input(target);
    input.pollPads([pad([0])]);
    expect(readIntent(input, BINDINGS[0])).toMatchObject({ hard: true, soft: false });
    expect(input.wasPressed('PadA')).toBe(true);
    input.endStep();
    input.pollPads([pad([1])]);
    expect(readIntent(input, BINDINGS[0])).toMatchObject({ hard: false, soft: true });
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

  it('a pad player ignores the keyboard, a keyboard player ignores pads', () => {
    const input = new Input(target);
    input.pollPads([pad([2])]);
    expect(readIntent(input, bindingsOf('pad', 0)).hard).toBe(true);
    expect(readIntent(input, bindingsOf('arrows')).hard).toBe(false);
  });

  it('pads go to the players who chose one, in order', () => {
    expect(padSlots(['pad', 'wasd'])).toEqual([0, -1]);
    expect(padSlots(['arrows', 'pad'])).toEqual([-1, 0]);
    expect(padSlots(['pad', 'pad'])).toEqual([0, 1]);
    const input = new Input(target);
    input.pollPads([pad([2]), pad([3])]);
    const [a, b] = padSlots(['pad', 'pad']);
    expect(readIntent(input, bindingsOf('pad', a)).hard).toBe(true);
    expect(readIntent(input, bindingsOf('pad', b)).soft).toBe(true);
  });

  it("two players can't pick the same keyboard keys", () => {
    expect(nextDevice(['arrows', 'wasd'], 1, -1, true)).toBe('pad');
    expect(nextDevice(['arrows', 'pad'], 1, 1, true)).toBe('wasd');
    expect(nextDevice(['arrows', 'pad'], 1, -1, true)).toBe('wasd');
    // On your own, any device.
    expect(nextDevice(['arrows', 'wasd'], 0, 1, false)).toBe('wasd');
  });

  it('until chosen, player 1 follows the last input used', () => {
    const keys: Record<string, (e: unknown) => void> = {};
    const input = new Input({ addEventListener: (t: string, cb: (e: unknown) => void) => (keys[t] = cb) } as unknown as Pick<Window, 'addEventListener'>);
    // A pad button: the gamepad.
    input.pollPads([pad([0])]);
    let d = followLastUsed(['arrows', 'wasd'], input);
    expect(d).toEqual(['pad', 'wasd']);
    input.endStep();
    // An arrow key: back to the keyboard.
    keys.keydown({ code: 'ArrowUp', repeat: false, preventDefault() {} });
    d = followLastUsed(d, input);
    expect(d).toEqual(['arrows', 'wasd']);
    input.endStep();
    // Nothing pressed: no change.
    expect(followLastUsed(d, input)).toBe(d);
  });

  describe('two players who have not picked', () => {
    const start = (devices: Parameters<typeof followLastUsed>[0]) => {
      const keys: Record<string, (e: unknown) => void> = {};
      const input = new Input({ addEventListener: (t: string, cb: (e: unknown) => void) => (keys[t] = cb) } as unknown as Pick<Window, 'addEventListener'>);
      let d = devices;
      const step = () => {
        d = followLastUsed(d, input, true);
        input.endStep();
        return d;
      };
      return {
        key: (code: string) => {
          keys.keydown({ code, repeat: false, preventDefault() {} });
          const got = step();
          keys.keyup({ code });
          return got;
        },
        pads: (...pressed: number[][]) => {
          input.pollPads(pressed.map((p) => pad(p)));
          const got = step();
          input.pollPads(pressed.map(() => pad()));
          return got;
        },
      };
    };

    it('keyboard first, then a pad: the pad is player 2, and it stays that way', () => {
      const p = start(['arrows', 'wasd']);
      p.key('ArrowDown');
      expect(p.pads([0])).toEqual(['arrows', 'pad']);
      expect(p.key('ArrowUp')).toEqual(['arrows', 'pad']);
      expect(p.pads([2])).toEqual(['arrows', 'pad']);
      // Player 1 would rather have the other keys.
      expect(p.key('KeyW')).toEqual(['wasd', 'pad']);
    });

    it('pad first, then the keyboard: player 2 gets whichever keys they press', () => {
      const p = start(['pad', 'wasd']);
      expect(p.key('ArrowUp')).toEqual(['pad', 'arrows']);
      expect(p.pads([0])).toEqual(['pad', 'arrows']);
      expect(p.key('KeyF')).toEqual(['pad', 'wasd']);
    });

    it('two pads: one each, and a stray key changes nothing until one is unplugged', () => {
      const p = start(['arrows', 'wasd']);
      p.pads([0], []);
      expect(p.pads([], [0])).toEqual(['pad', 'pad']);
      expect(p.key('ArrowUp')).toEqual(['pad', 'pad']);
      p.pads([]);
      expect(p.key('ArrowUp')).toEqual(['pad', 'arrows']);
    });

    it('two on the keyboard: nothing changes', () => {
      const p = start(['arrows', 'wasd']);
      p.key('KeyW');
      expect(p.key('ArrowUp')).toEqual(['arrows', 'wasd']);
    });
  });
});
