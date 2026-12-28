import { roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import { kingName } from '../game/king';
import type { OnlineSession } from '../net/session';
import { button } from '../render/button';
import type { App } from './scene';

/** What comes of a challenge: a room to join, or a member to play here. */
export type ChallengeMatch = { code: string; ball: number } | { member: number };

const OPEN_KEYS = ['KeyX', 'PadStart'];
const YES_KEYS = ['KeyY', 'PadStart'];
const NO_KEYS = ['KeyN', 'PadBack'];
const PICKS: readonly string[][] = [
  ['Digit1', 'Numpad1', 'Pad0X'], ['Digit2', 'Numpad2', 'Pad0Y'], ['Digit3', 'Numpad3', 'Pad0A'], ['Digit4', 'Numpad4', 'Pad0B'],
  ['Digit5', 'Numpad5', 'Pad0RB'], ['Digit6', 'Numpad6'], ['Digit7', 'Numpad7'],
];
const PAD_NAMES = ['X', 'Y', 'A', 'B', 'RB'];
/** The list closes by itself after this long; a question goes away after this long, as the server's does (s). */
const OPEN_FOR = 6;
const ASK_FOR = 15;
const NOTE_FOR = 2.5;
const X = VIEW_W - 314;
const TOP = 122;

/** King of the Court: asking someone for a singles match, and being asked. */
export class ChallengeDesk {
  private listOpen = 0;
  private asking: { to: number; name: string; t: number } | null = null;
  private asked: { from: number; ball: number; t: number }[] = [];
  private note: { line: string; t: number } | null = null;

  constructor(
    private app: App,
    private session: OnlineSession,
    private onMatch: (m: ChallengeMatch) => void,
  ) {}

  /** The buttons are for picking now, not for hitting. */
  get open(): boolean {
    return this.listOpen > 0;
  }

  /** Everyone else here: people first. */
  private others(): number[] {
    const k = this.session.sim.king!;
    const all = [...k.seats, ...k.queue].filter((n) => n !== this.session.you);
    return [...all.filter((n) => k.who[n] === 'human'), ...all.filter((n) => k.who[n] === 'cpu')].slice(0, PICKS.length);
  }

  private name(n: number): string {
    return kingName(this.session.sim.king!, n, this.session.you);
  }

  /** `chatting`: the quick chat's open, and Back closes that. Returns whether it answered someone, so the press isn't used twice. */
  update(dt: number, chatting = false): boolean {
    const { session, app } = this;
    const inp = app.input;
    for (const m of session.news.splice(0)) {
      if (m.t === 'matched') this.onMatch(m);
      else if (m.t === 'challenged') {
        this.asked.push({ from: m.from, ball: m.ball, t: ASK_FOR });
        app.sound.play('point_won');
      } else if (m.t === 'withdrawn') this.asked = this.asked.filter((a) => a.from !== m.from);
      else if (this.asking) this.say(`${this.asking.name}: not just now`);
    }
    if (this.note && (this.note.t -= dt) <= 0) this.note = null;
    if (this.asking && (this.asking.t -= dt) <= 0) this.say('No answer');
    this.asked = this.asked.filter((a) => (a.t -= dt) > 0);

    if (this.listOpen > 0) {
      this.listOpen = Math.max(0, this.listOpen - dt);
      const who = this.others();
      const pick = PICKS.findIndex((keys) => inp.wasPressed(...keys));
      if (pick >= 0 && pick < who.length) this.ask(who[pick]);
      else if (inp.wasPressed(...OPEN_KEYS)) this.listOpen = 0;
      return false;
    }
    const a = this.asked[0];
    const yes = inp.wasPressed(...YES_KEYS);
    if (a && (yes || inp.wasPressed(...(chatting ? ['KeyN'] : NO_KEYS)))) {
      session.answer(a.from, yes);
      this.asked.shift();
      app.sound.play(yes ? 'ui_select' : 'ui_back');
      return true;
    }
    if (!this.asking && this.others().length && inp.wasPressed(...OPEN_KEYS)) {
      this.listOpen = OPEN_FOR;
      app.sound.play('ui_move');
    }
    return false;
  }

  private ask(n: number): void {
    this.listOpen = 0;
    this.app.sound.play('ui_select');
    if (this.session.sim.king!.who[n] === 'cpu') {
      this.onMatch({ member: n });
      return;
    }
    this.session.challenge(n, this.app.settings.ballIndex);
    this.asking = { to: n, name: this.name(n), t: ASK_FOR };
  }

  private say(line: string): void {
    this.asking = null;
    this.note = { line, t: NOTE_FOR };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    // Only what they're holding: on a pad, "X" is a hard shot.
    const pad = this.app.settings.devices[0] === 'pad';
    const a = this.asked[0];
    if (this.listOpen > 0) {
      const who = this.others();
      const row = inp.touch ? 42 : 30;
      const { bodies, king } = this.session.sim;
      roundRect(ctx, X, TOP, 300, 44 + who.length * row, 12, 'rgba(10,14,26,0.92)', '#5be49b');
      text(ctx, `SINGLES ON ${BALL_TYPES[this.app.settings.ballIndex].name.toUpperCase()}: WHO WITH?`, X + 16, TOP + 20, { size: 13, align: 'left', color: '#5be49b', weight: '800' });
      who.forEach((n, i) => {
        const y = TOP + 40 + (i + 0.5) * row;
        inp.zone(X, y - row / 2, 300, row, PICKS[i][0]);
        text(ctx, inp.touch ? this.name(n) : `${pad ? PAD_NAMES[i] ?? '' : i + 1}   ${this.name(n)}`, X + 16, y, { size: 17, align: 'left', color: bodies[n].color, weight: '700' });
        if (king!.who[n] === 'cpu') text(ctx, 'computer', X + 284, y, { size: 12, align: 'right', color: '#9aa4bf', weight: '600' });
      });
      return;
    }
    if (a) {
      roundRect(ctx, X, TOP, 300, inp.touch ? 120 : 98, 12, 'rgba(10,14,26,0.94)', '#ffd23a');
      text(ctx, `${this.name(a.from)} wants a match`, X + 150, TOP + 24, { size: 19, color: '#ffd23a', weight: '800' });
      if (inp.touch) {
        button(ctx, inp, X + 14, TOP + 52, 130, 54, 'PLAY', 'KeyY', { primary: true, size: 22 });
        button(ctx, inp, X + 156, TOP + 52, 130, 54, 'NOT NOW', 'KeyN', { size: 20 });
      } else {
        text(ctx, `singles on ${BALL_TYPES[a.ball].name}`, X + 150, TOP + 48, { size: 14, color: '#dfe4f2', weight: '600' });
        text(ctx, pad ? 'START: play   ·   BACK: not now' : 'Y: play   ·   N: not now', X + 150, TOP + 74, { size: 15, color: '#ffffff', weight: '700' });
      }
      return;
    }
    const line = this.asking ? `Asked ${this.asking.name}… ${Math.ceil(this.asking.t)}` : this.note?.line;
    // On your own among friends: nobody to ask.
    if (!line && !this.others().length) return;
    roundRect(ctx, X, TOP, 300, 40, 10, 'rgba(10,14,26,0.82)', line ? '#ffd23a' : undefined);
    text(ctx, line ?? (inp.touch ? 'TAP: CHALLENGE TO A MATCH' : `${pad ? 'START' : 'X'}: challenge to a match`), X + 150, TOP + 20, { size: 15, color: line ? '#ffd23a' : '#5be49b', weight: '700' });
    if (!line) inp.zone(X, TOP, 300, 40, 'KeyX');
  }
}
