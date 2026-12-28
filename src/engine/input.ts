import { TouchControls } from './touch';

const PREVENT_DEFAULT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab',
]);

/** The bits of a browser Gamepad we read (standard mapping). */
export interface PadState {
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

/** Standard-mapping buttons: A/✕ 0, B/○ 1, X/□ 2, Y/△ 3, LB 4, RB 5, Back 8, Start 9, d-pad 12–15. */
const PAD_BUTTONS: Record<string, number[]> = {
  // Shots: X/□ hard and Y/△ soft are the main pair; A/✕ and the shoulders also work.
  Hard: [2, 0, 5],
  Soft: [3, 1, 4],
  Up: [12],
  Down: [13],
  Left: [14],
  Right: [15],
  Start: [9],
  Back: [8],
  // Single buttons, for menus that need them (quick chat, challenges).
  A: [0],
  B: [1],
  X: [2],
  Y: [3],
  RB: [5],
};
/** Stick movement below this is ignored. */
export const STICK_DEADZONE = 0.25;
/** Stick past this counts as a menu direction press. */
const STICK_MENU = 0.6;

function readPads(): (PadState | null)[] {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
  return [...navigator.getGamepads()];
}

/**
 * Keyboard state by `KeyboardEvent.code` (layout-independent physical keys).
 * `wasPressed` is true until the end of the next simulation step.
 *
 * Gamepads show up as virtual codes: per player slot (`Pad0Hard`, `Pad1Up`…,
 * first connected pad is slot 0) and for menus from any pad (`PadA`, `PadB`,
 * `PadUp`…, `PadStart`, `PadBack`).
 */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  /** Playing by touch: the last thing used was a finger on the screen. */
  touch = false;
  /** Fingers drive the thumb controls now (a rally's on), except on a zone. Set by the main loop. */
  playing = false;
  readonly controls = new TouchControls();
  /** Page position to game coordinates. Set by the main loop, which knows the scaling. */
  toView: (x: number, y: number) => { x: number; y: number } = (x, y) => ({ x, y });
  /** What can be tapped or clicked on screen now: scenes list these as they draw. */
  private zones: { x: number; y: number; w: number; h: number; on: string | (() => void) }[] = [];
  private sticks: ({ x: number; y: number } | null)[] = [null, null];

  constructor(target: Pick<Window, 'addEventListener'>) {
    target.addEventListener('keydown', (e) => {
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.touch = false;
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    // Keys released while the window was unfocused never send keyup. Pads are
    // polled, so their state stays (clearing it would fake a fresh press).
    target.addEventListener('blur', () => {
      for (const code of [...this.down]) if (!code.startsWith('Pad')) this.down.delete(code);
      this.controls.reset();
    });
    target.addEventListener('pointerdown', (e) => this.pointerDown(e));
    target.addEventListener('pointermove', (e) => {
      if (!this.controls.stick) return;
      const p = this.toView(e.clientX, e.clientY);
      this.controls.move(e.pointerId, p.x, p.y);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      target.addEventListener(type, (e) => {
        this.controls.up(e.pointerId);
        this.syncTouch();
      });
    }
  }

  /** A zone if there's one there; else the thumb controls in play; else, on a screen with nothing to aim at, 'Tap' (which counts as confirm). */
  private pointerDown(e: PointerEvent): void {
    this.touch = e.pointerType === 'touch';
    const { x, y } = this.toView(e.clientX, e.clientY);
    // Fingers are blunt: a little slack round each zone, the latest drawn winning.
    const slack = this.touch ? 10 : 0;
    const hit = [...this.zones].reverse().find((z) => x >= z.x - slack && x <= z.x + z.w + slack && y >= z.y - slack && y <= z.y + z.h + slack);
    if (hit) {
      if (typeof hit.on === 'string') this.press(hit.on);
      else hit.on();
    } else if (this.playing) {
      if (!this.touch) return;
      this.controls.down(e.pointerId, x, y);
      this.syncTouch();
    } else if (this.zones.length === 0) this.pressed.add('Tap');
  }

  private syncTouch(): void {
    const dive = this.controls.isHeld('dive');
    this.setPad('TouchHard', dive || this.controls.isHeld('hard'));
    this.setPad('TouchSoft', dive || this.controls.isHeld('soft'));
  }

  /** Fingers on the court play (or, when paused or in a menu, don't). */
  setPlaying(on: boolean): void {
    if (this.playing && !on) {
      this.controls.reset();
      this.syncTouch();
    }
    this.playing = on;
  }

  /** As if this key had just been pressed. */
  press(code: string): void {
    this.pressed.add(code);
  }

  /** Scenes call this as they start to draw, then `zone` for everything that can be tapped. */
  clearZones(): void {
    this.zones = [];
  }

  zone(x: number, y: number, w: number, h: number, on: string | (() => void)): void {
    this.zones.push({ x, y, w, h, on });
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  wasPressed(...codes: string[]): boolean {
    return codes.some((c) => this.pressed.has(c));
  }

  /** Was any key or button whose code passes `test` pressed this step? */
  pressedAny(test: (code: string) => boolean): boolean {
    for (const c of this.pressed) if (test(c)) return true;
    return false;
  }

  /** How many gamepads are connected (up to 2 are used). */
  padCount(): number {
    return this.sticks.filter((s) => s !== null).length;
  }

  /** Is a gamepad connected for this player slot? */
  padConnected(slot: number): boolean {
    return this.sticks[slot] !== null;
  }

  /** Left stick for this player slot (x right, y toward the back), deadzone applied; null if none. */
  padStick(slot: number): { x: number; y: number } | null {
    return this.sticks[slot];
  }

  /** Read gamepads (call once per step, before the scene reads input). */
  pollPads(pads: readonly (PadState | null)[] = readPads()): void {
    const connected = pads.filter((p): p is PadState => !!p);
    const menu: Record<string, boolean> = { A: false, B: false, Up: false, Down: false, Left: false, Right: false, Start: false, Back: false };
    for (let slot = 0; slot < 2; slot++) {
      const pad = connected[slot];
      if (!pad) {
        this.sticks[slot] = null;
        for (const name of Object.keys(PAD_BUTTONS)) this.setPad(`Pad${slot}${name}`, false);
        continue;
      }
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      const mag = Math.hypot(ax, ay);
      const k = mag > STICK_DEADZONE ? Math.min(1, (mag - STICK_DEADZONE) / (1 - STICK_DEADZONE)) / mag : 0;
      this.sticks[slot] = { x: ax * k, y: ay * k };
      for (const [name, idx] of Object.entries(PAD_BUTTONS)) {
        const on = idx.some((i) => pad.buttons[i]?.pressed);
        this.setPad(`Pad${slot}${name}`, on);
        if (name in menu) menu[name] ||= on;
      }
      menu.A ||= !!pad.buttons[0]?.pressed;
      menu.B ||= !!pad.buttons[1]?.pressed;
      menu.Up ||= ay < -STICK_MENU;
      menu.Down ||= ay > STICK_MENU;
      menu.Left ||= ax < -STICK_MENU;
      menu.Right ||= ax > STICK_MENU;
    }
    for (const [name, on] of Object.entries(menu)) this.setPad(`Pad${name}`, on);
  }

  private setPad(code: string, on: boolean): void {
    if (on && !this.down.has(code)) {
      if (code.startsWith('Pad')) this.touch = false;
      this.pressed.add(code);
      this.down.add(code);
    } else if (!on) this.down.delete(code);
  }

  endStep(): void {
    this.pressed.clear();
  }
}
