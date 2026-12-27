import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import { DEVICE_LABEL } from '../game/controls';
import { CODE_LETTERS, isRoomCode, newRoomCode, type MatchConfig, type ServerMsg } from '../net/protocol';
import { OnlineSession } from '../net/session';
import { RoomSocket, findCourt } from '../net/socket';
import type { ChallengeMatch } from './challenge';
import { drawBackdrop } from '../render/courtRenderer';
import { MatchScene } from './match';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, PLAYER_COLORS, UP_KEYS, type App, type Scene } from './scene';
import { SetupScene } from './setup';

/**
 * king: on a King of the Court court, where everyone waits (the way in) ·
 * menu: the other ways to play · hosting / typing: a private match by code ·
 * joining: on the way into a room.
 */
type Stage = 'king' | 'menu' | 'hosting' | 'typing' | 'joining';

export const ONLINE_ERRORS: Record<string, string> = {
  noroom: 'No room with that code. Check it with your opponent.',
  full: 'That room is full.',
  taken: 'That code was taken: try again.',
  closed: 'Couldn\'t reach the server. Check your connection and try again.',
  left: 'Your opponent left.',
  away: 'You were off court for a while, so your place went to someone else.',
};

const MENU = [
  { label: 'KING OF THE COURT', sub: 'Join in with whoever is about, and challenge anyone to a match' },
  { label: 'KING WITH FRIENDS', sub: 'A court of your own: up to six of you, with a code to share' },
  { label: 'PRIVATE MATCH', sub: 'Just the two of you, with a code to share' },
  { label: 'JOIN WITH A CODE', sub: 'Type the 4 letters your friend gives you' },
];

/** Matches from a challenge: one game, point-a-rally. */
const SINGLES: Omit<MatchConfig, 'seed' | 'ball'> = { gamesToWin: 1, scoring: 'par' };
/** Courts to try before giving up, if each fills as we get there. */
const MAX_TRIES = 4;

/** Playing online: straight on to a King of the Court court, with private rooms a step back. */
export class OnlineScene implements Scene {
  private stage: Stage;
  private choice = 0;
  private code = '';
  /** A room for two we're waiting in or joining. */
  private room: RoomSocket | null = null;
  private error = '';
  /** On court while you wait: the King's court, or a knock-about with a member until there is one. */
  private court: MatchScene | null = null;
  private king: RoomSocket | null = null;
  /** ...and it's really going (not still being joined). */
  private kingOn = false;
  /** Looking for a court to join; and couldn't get one, so don't keep trying. */
  private finding = false;
  private noKing = false;
  private tries = 0;
  /** King with friends: its code. */
  private kingCode = '';
  private gone = false;

  constructor(
    private app: App,
    error = '',
  ) {
    this.error = error;
    // Something went wrong: say so before going back on.
    this.stage = error ? 'menu' : 'king';
    app.settings.member = undefined;
  }

  /** Thumb controls are up while you're on court. */
  get touchPlay(): boolean {
    return this.court !== null;
  }

  /** On court while waiting for someone (and for the moment it takes to join them). */
  private updateCourt(dt: number): void {
    const waiting = this.stage === 'king' || this.stage === 'hosting' || (this.stage === 'joining' && this.court !== null);
    if (!waiting) {
      this.leaveKing();
      return;
    }
    if (!this.king && !this.finding && !this.noKing) void this.findKing();
    if (this.king && !this.kingOn) this.pollKing(this.king);
    if (this.stage === 'king' || this.stage === 'hosting' || this.stage === 'joining') {
      this.court ??= new MatchScene(this.app, null, this.app.settings.ballIndex);
      this.court.update(dt);
    }
  }

  private async findKing(not: number | null = null): Promise<void> {
    this.finding = true;
    const n = await findCourt(not);
    this.finding = false;
    // Moved on while we were asking.
    if (this.gone || this.king || (this.stage !== 'king' && this.stage !== 'hosting')) return;
    if (n === null) this.kingFailed('closed');
    else {
      this.courtNo = n;
      this.king = new RoomSocket(`KING${n}`, 'auto');
    }
  }
  private courtNo = 0;

  private pollKing(socket: RoomSocket): void {
    for (const m of socket.take()) {
      if (m.t === 'start') {
        this.enterKing(socket, m);
        return;
      }
      if (m.t !== 'error') continue;
      socket.close();
      this.king = null;
      if (m.reason === 'taken' && this.kingCode) this.hostKing();
      else if (m.reason === 'full' && !this.kingCode && ++this.tries < MAX_TRIES) void this.findKing(this.courtNo);
      else this.kingFailed(m.reason);
      return;
    }
    if (socket.state === 'closed') this.kingFailed('closed');
  }

  /** On to the court: it's already going. */
  private enterKing(socket: RoomSocket, start: Extract<ServerMsg, { t: 'start' }>): void {
    const session = new OnlineSession(start, (msg) => socket.send(msg));
    this.king = socket;
    this.kingOn = true;
    this.tries = 0;
    this.court = new MatchScene(this.app, {
      session,
      socket,
      onQuit: (reason) => this.kingFailed(reason ?? 'closed'),
      onMatch: (m) => this.takeMatch(m),
    });
  }

  /** No King's court to be had (or we've lost it). If that's what you were here for, back to the menu; otherwise it's a knock-about. */
  private kingFailed(why: string): void {
    this.leaveKing();
    this.noKing = true;
    if (this.stage !== 'king') return;
    this.error = ONLINE_ERRORS[why] ?? ONLINE_ERRORS.closed;
    this.stage = 'menu';
  }

  private leaveKing(): void {
    this.king?.close();
    this.king = null;
    this.kingOn = false;
    this.court = null;
  }

  /** A challenge taken up: a member to play here, or a room for the two of you. */
  private takeMatch(m: ChallengeMatch): void {
    if ('code' in m) {
      this.ball = m.ball;
      this.room?.close();
      this.join(m.code, 'auto');
      return;
    }
    this.close();
    this.app.settings.mode = 'online';
    this.app.settings.member = m.member;
    this.app.go(new MatchScene(this.app));
  }

  private close(): void {
    this.gone = true;
    this.room?.close();
    this.room = null;
    this.leaveKing();
  }

  update(dt = 1 / 120): void {
    const inp = this.app.input;
    // On court, only keys that don't also play a shot.
    if (inp.wasPressed(...(this.court ? ['Escape'] : BACK_KEYS))) {
      this.app.sound.play('ui_back');
      this.back();
      if (!this.gone) this.updateCourt(dt);
      return;
    }
    const up = inp.wasPressed(...UP_KEYS);
    const down = inp.wasPressed(...DOWN_KEYS);
    const confirm = inp.wasPressed(...CONFIRM_KEYS);
    if (this.stage === 'menu') {
      if (up || down) {
        this.choice = (this.choice + (down ? 1 : MENU.length - 1)) % MENU.length;
        this.app.sound.play('ui_move');
      }
      if (confirm) {
        this.app.sound.play('ui_select');
        this.error = '';
        this.noKing = false;
        this.tries = 0;
        this.kingCode = '';
        if (this.choice === 0) this.stage = 'king';
        else if (this.choice === 1) this.hostKing();
        else if (this.choice === 2) this.host();
        else {
          this.stage = 'typing';
          this.code = '';
        }
      }
    } else if (this.stage === 'typing') {
      for (let c = 65; c <= 90; c++) {
        const letter = String.fromCharCode(c);
        if (inp.wasPressed(`Key${letter}`) && this.code.length < 4) this.code += letter;
      }
      if (inp.wasPressed('Backspace')) this.code = this.code.slice(0, -1);
      if (this.code.length === 4 && confirm) {
        if (isRoomCode(this.code)) this.join(this.code, 'guest');
        else this.error = ONLINE_ERRORS.noroom;
      }
    }
    if (this.room) this.pollRoom(this.room);
    if (!this.gone) this.updateCourt(dt);
  }

  /** ESC: one step back, and from the menu to setup. */
  private back(): void {
    if (this.stage === 'menu') {
      this.close();
      this.app.go(new SetupScene(this.app));
      return;
    }
    this.room?.close();
    this.room = null;
    this.kingCode = '';
    this.leaveKing();
    this.stage = 'menu';
  }

  private host(): void {
    const o = this.app.options;
    this.code = newRoomCode();
    this.room = new RoomSocket(this.code, 'host', { ball: this.app.settings.ballIndex, gamesToWin: o.gamesToWin, scoring: o.scoring });
    this.stage = 'hosting';
  }

  /** King with friends: a court of our own, on our ball. */
  private hostKing(): void {
    this.kingCode = newRoomCode();
    this.king = new RoomSocket(this.kingCode, 'host', { ball: this.app.settings.ballIndex, gamesToWin: 1, scoring: 'king' });
    this.kingOn = false;
    this.stage = 'king';
  }

  private join(code: string, role: 'guest' | 'auto'): void {
    this.code = code;
    this.room = new RoomSocket(code, role, role === 'auto' ? { ball: this.ball, ...SINGLES } : undefined);
    this.stage = 'joining';
  }
  private ball = 0;

  private pollRoom(socket: RoomSocket): void {
    for (const m of socket.take()) {
      this.onRoomMessage(socket, m);
      // It's someone else's now (or we've gone on court): the rest is for them.
      if (this.room !== socket) return;
    }
    if (socket.state === 'closed') {
      this.error = ONLINE_ERRORS.closed;
      this.room = null;
      this.stage = 'menu';
    }
  }

  private onRoomMessage(socket: RoomSocket, m: ServerMsg): void {
    if (m.t === 'error') {
      socket.close();
      if (m.reason === 'taken' && this.stage === 'hosting') {
        this.host();
        return;
      }
      this.error = ONLINE_ERRORS[m.reason];
      this.room = null;
      this.stage = m.reason === 'noroom' ? 'typing' : 'menu';
    } else if (m.t === 'start' && m.config.scoring === 'king') {
      // The code was for a King of the Court.
      this.room = null;
      this.kingCode = this.code;
      this.stage = 'king';
      this.enterKing(socket, m);
    } else if (m.t === 'start') {
      const names: [string, string] = m.you === 0 ? ['YOU', 'OPPONENT'] : ['OPPONENT', 'YOU'];
      const session = new OnlineSession(m, (msg) => socket.send(msg), names, PLAYER_COLORS);
      this.room = null;
      this.close();
      this.app.settings.mode = 'online';
      this.app.sound.play('point_won');
      this.app.go(new MatchScene(this.app, { session, socket }));
    }
  }

  render(ctx: CanvasRenderingContext2D, alpha = 0): void {
    const inp = this.app.input;
    if (this.court) {
      this.court.render(ctx, alpha);
      this.drawWaiting(ctx, this.court);
      return;
    }
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, 'PLAY ONLINE', VIEW_W / 2, 70, { size: 40, weight: '900' });
    const cx = VIEW_W / 2;
    if (this.stage === 'menu') this.drawMenu(ctx);
    else if (this.stage !== 'hosting') {
      text(ctx, this.stage === 'joining' ? `Joining${this.dots()}` : 'Type the room code', cx, 200, { size: 20, color: '#b8c0d6', weight: '600' });
      this.drawCode(ctx, this.code.padEnd(4, '·'), 280);
      if (this.stage === 'typing') this.drawLetters(ctx);
      if (this.stage === 'typing' && !inp.touch) text(ctx, 'letters to type  ·  BACKSPACE to fix  ·  ENTER to join', cx, 352, { size: 16, color: '#dfe4f2', weight: '600' });
    }
    if (this.error) text(ctx, this.error, cx, inp.touch ? 625 : 600, { size: inp.touch ? 20 : 17, color: '#ff8a7a', weight: '700' });
    if (inp.touch) {
      button(ctx, inp, 40, 648, 200, 60, 'BACK', 'Escape');
      if (this.stage === 'typing' && this.code.length === 4) button(ctx, inp, cx - 130, 648, 260, 60, 'JOIN', 'Enter', { primary: true });
      return;
    }
    text(ctx, `You play with: ${DEVICE_LABEL[this.app.settings.devices[0]]} (Player 1's input on the setup screen)  ·  ↑↓ choose  ·  ENTER pick  ·  ESC back`, cx, 690, { size: 14, color: '#9aa4bf', weight: '500' });
  }

  /** Over the court: the way out, and a code to send if there is one (or, in a knock-about, what we're waiting for). */
  private drawWaiting(ctx: CanvasRenderingContext2D, court: MatchScene): void {
    const cx = VIEW_W / 2;
    const { touch } = this.app.input;
    button(ctx, this.app.input, 14, 8, 150, 40, touch ? 'BACK' : 'ESC  LEAVE', 'Escape', { size: 16 });
    const code = this.stage === 'hosting' ? this.code : this.kingCode;
    if (this.kingOn) {
      if (this.stage === 'joining') {
        roundRect(ctx, cx - 170, 200, 340, 56, 14, 'rgba(18,24,42,0.95)', '#5be49b');
        text(ctx, `Off to your match${this.dots()}`, cx, 228, { size: 24, color: '#5be49b', weight: '800' });
      } else if (code) {
        roundRect(ctx, 14, 330, 244, 84, 10, 'rgba(10,14,26,0.88)', '#5be49b');
        text(ctx, this.stage === 'hosting' ? 'PRIVATE MATCH: SEND THIS CODE' : 'SEND YOUR FRIENDS THIS CODE', 136, 350, { size: 12, color: '#b8c0d6', weight: '700' });
        text(ctx, [...code].join(' '), 136, 387, { size: 40, color: '#ffd23a', weight: '900' });
      }
      return;
    }
    const { shots, best } = court.rally ?? { shots: 0, best: 0 };
    roundRect(ctx, cx - 330, 8, 660, 82, 12, 'rgba(10,14,26,0.88)', '#5be49b');
    if (this.stage === 'hosting') {
      text(ctx, 'ROOM CODE', cx - 304, 28, { size: 17, align: 'left', color: '#b8c0d6', weight: '700' });
      text(ctx, [...code].join(' '), cx - 304, 60, { size: 40, align: 'left', color: '#ffd23a', weight: '900' });
      text(ctx, `Send it to your friend${this.dots()}`, cx + 304, 34, { size: 20, align: 'right', weight: '700' });
      text(ctx, `Rally ${shots}  ·  best ${best}`, cx + 304, 64, { size: 18, align: 'right', color: '#5be49b', weight: '700' });
    } else {
      text(ctx, this.stage === 'joining' ? `Off to your match${this.dots()}` : `Finding you a court${this.dots()}`, cx, 34, { size: 23, color: '#ffd23a', weight: '800' });
      text(ctx, `Rally ${shots}  ·  best ${best}`, cx, 65, { size: 18, color: '#5be49b', weight: '700' });
    }
  }

  private drawMenu(ctx: CanvasRenderingContext2D): void {
    const cx = VIEW_W / 2;
    MENU.forEach((m, i) => {
      const y = 190 + i * 96;
      const sel = i === this.choice;
      roundRect(ctx, cx - 320, y - 36, 640, 72, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      text(ctx, m.label, cx, y - 6, { size: 24 });
      this.app.input.zone(cx - 320, y - 36, 640, 72, () => ((this.choice = i), this.app.input.press('Enter')));
      const sub = i === 1 || i === 2 ? `${m.sub}. Your ball: ${BALL_TYPES[this.app.settings.ballIndex].name}` : m.sub;
      text(ctx, sub, cx, y + 20, { size: 14, color: '#b8c0d6', weight: '500' });
    });
  }

  /** The letters codes use, to tap (there's no keyboard on a phone). */
  private drawLetters(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    [...CODE_LETTERS].forEach((c, i) => button(ctx, inp, 270 + (i % 10) * 75, 385 + Math.floor(i / 10) * 75, 65, 65, c, `Key${c}`, { size: 28 }));
    button(ctx, inp, VIEW_W / 2 - 90, 540, 180, 54, '⌫  FIX', 'Backspace', { size: 20 });
  }

  private dots(): string {
    return '.'.repeat(1 + (Math.floor(Date.now() / 400) % 3));
  }

  private drawCode(ctx: CanvasRenderingContext2D, code: string, y: number): void {
    [...code].forEach((c, i) => {
      const x = VIEW_W / 2 + (i - 1.5) * 90;
      roundRect(ctx, x - 36, y - 44, 72, 88, 12, 'rgba(255,255,255,0.08)', '#5be49b');
      text(ctx, c, x, y, { size: 54, weight: '900' });
    });
  }
}
