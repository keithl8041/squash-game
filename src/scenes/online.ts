import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import { DEVICE_LABEL } from '../game/controls';
import { CODE_LETTERS, isRoomCode, newRoomCode, type MatchConfig, type ServerMsg } from '../net/protocol';
import { OnlineSession } from '../net/session';
import { LobbySocket, RoomSocket } from '../net/socket';
import { drawBackdrop } from '../render/courtRenderer';
import { drawBallBadge } from '../render/hud';
import { MatchScene } from './match';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, PLAYER_COLORS, UP_KEYS, type App, type Scene } from './scene';
import { SetupScene } from './setup';

/**
 * menu: quick match / private room / join · balls: pick a ball for a quick
 * match · queued: waiting for an opponent · hosting / typing / joining:
 * private rooms.
 */
type Stage = 'menu' | 'balls' | 'queued' | 'hosting' | 'typing' | 'joining';

export const ONLINE_ERRORS: Record<string, string> = {
  noroom: 'No room with that code. Check it with your opponent.',
  full: 'That room already has two players.',
  taken: 'That code was taken: try again.',
  closed: 'Couldn\'t reach the server. Check your connection and try again.',
  left: 'Your opponent left.',
};

const MENU = [
  { label: 'QUICK MATCH', sub: 'Play whoever else is waiting on the same ball' },
  { label: 'CREATE A PRIVATE ROOM', sub: 'Get a code to send a friend' },
  { label: 'JOIN A PRIVATE ROOM', sub: 'Type the 4-letter code your friend gives you' },
];

/** Quick matches: one game, point-a-rally. */
const QUICK: Omit<MatchConfig, 'seed' | 'ball'> = { gamesToWin: 1, scoring: 'par' };

/** The online lobby: quick match by ball (with live counts), or a private room by code. */
export class OnlineScene implements Scene {
  private stage: Stage = 'menu';
  private choice = 0;
  private ball: number;
  private code = '';
  private room: RoomSocket | null = null;
  private lobby: LobbySocket | null = null;
  private counts: { waiting: number[]; playing: number[] } | null = null;
  private error = '';
  /** While you wait: a knock-about on the ball you'll play with. */
  private knock: MatchScene | null = null;

  constructor(
    private app: App,
    error = '',
  ) {
    this.error = error;
    this.ball = app.settings.ballIndex;
    // Connect to the lobby straight away, so the menu shows who's about.
    this.lobby = new LobbySocket();
  }

  /** Thumb controls are up during the knock-about. */
  get touchPlay(): boolean {
    return this.knock !== null;
  }

  /** On court while waiting for someone (and for the moment it takes to join them). */
  private updateKnock(dt: number): void {
    const waiting = this.stage === 'queued' || this.stage === 'hosting' || (this.stage === 'joining' && this.knock !== null);
    if (!waiting) this.knock = null;
    else this.knock ??= new MatchScene(this.app, null, this.stage === 'queued' ? this.ball : this.app.settings.ballIndex);
    this.knock?.update(dt);
  }

  update(dt = 1 / 120): void {
    const inp = this.app.input;
    // On court, only keys that don't also play a shot.
    if (inp.wasPressed(...(this.knock ? ['Escape', 'PadBack'] : BACK_KEYS))) {
      this.app.sound.play('ui_back');
      this.back();
      this.updateKnock(dt);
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
        if (this.choice === 0) this.stage = 'balls';
        else if (this.choice === 1) this.host();
        else {
          this.stage = 'typing';
          this.code = '';
        }
      }
    } else if (this.stage === 'balls') {
      if (up || down) {
        this.ball = (this.ball + (down ? 1 : BALL_TYPES.length - 1)) % BALL_TYPES.length;
        this.app.sound.play('ui_move');
      }
      if (confirm && this.lobby) {
        this.app.sound.play('ui_select');
        this.lobby.send({ t: 'queue', ball: this.ball });
        this.stage = 'queued';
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
    this.pollLobby();
    if (this.room) this.pollRoom(this.room);
    this.updateKnock(dt);
  }

  /** ESC: one step back (cancelling a queue or a room), and from the menu to setup. */
  private back(): void {
    if (this.stage === 'menu') {
      this.lobby?.close();
      this.app.go(new SetupScene(this.app));
      return;
    }
    if (this.stage === 'queued') {
      this.lobby?.send({ t: 'cancel' });
      this.stage = 'balls';
      return;
    }
    this.room?.close();
    this.room = null;
    this.stage = 'menu';
  }

  private host(): void {
    const o = this.app.options;
    this.code = newRoomCode();
    this.room = new RoomSocket(this.code, 'host', { ball: this.app.settings.ballIndex, gamesToWin: o.gamesToWin, scoring: o.scoring });
    this.stage = 'hosting';
  }

  private join(code: string, role: 'guest' | 'auto'): void {
    this.code = code;
    this.room = new RoomSocket(code, role, role === 'auto' ? { ball: this.ball, ...QUICK } : undefined);
    this.stage = 'joining';
  }

  private pollLobby(): void {
    if (!this.lobby) return;
    for (const m of this.lobby.take()) {
      if (m.t === 'counts') this.counts = m;
      else if (m.t === 'matched' && this.stage === 'queued') this.join(m.code, 'auto');
    }
    if (this.lobby.state === 'closed' && (this.stage === 'balls' || this.stage === 'queued')) {
      this.error = ONLINE_ERRORS.closed;
      this.stage = 'menu';
      this.lobby = null;
    }
  }

  private pollRoom(socket: RoomSocket): void {
    for (const m of socket.take()) this.onRoomMessage(socket, m);
    if (this.room === socket && socket.state === 'closed') {
      this.error = ONLINE_ERRORS.closed;
      this.room = null;
      this.stage = 'menu';
    }
  }

  private onRoomMessage(socket: RoomSocket, m: ServerMsg): void {
    if (m.t === 'error') {
      if (m.reason === 'taken' && this.stage === 'hosting') {
        socket.close();
        this.host();
        return;
      }
      this.error = ONLINE_ERRORS[m.reason];
      this.room = null;
      socket.close();
      this.stage = m.reason === 'noroom' ? 'typing' : 'menu';
    } else if (m.t === 'start') {
      const names: [string, string] = m.you === 0 ? ['YOU', 'OPPONENT'] : ['OPPONENT', 'YOU'];
      const session = new OnlineSession(m, (msg) => socket.send(msg), names, PLAYER_COLORS);
      this.room = null;
      this.lobby?.close();
      this.app.settings.mode = 'online';
      this.knock = null;
      this.app.sound.play('point_won');
      this.app.go(new MatchScene(this.app, { session, socket }));
    }
  }

  render(ctx: CanvasRenderingContext2D, alpha = 0): void {
    const inp = this.app.input;
    if (this.knock) {
      this.knock.render(ctx, alpha);
      this.drawWaiting(ctx, this.knock);
      return;
    }
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, 'PLAY ONLINE', VIEW_W / 2, 70, { size: 40, weight: '900' });
    const cx = VIEW_W / 2;
    if (this.stage === 'menu') this.drawMenu(ctx);
    else if (this.stage === 'balls') this.drawBalls(ctx);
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

  /** Over the knock-about: who we're waiting for (or the code to send), the rally, and the way out. */
  private drawWaiting(ctx: CanvasRenderingContext2D, knock: MatchScene): void {
    const cx = VIEW_W / 2;
    const { shots, best } = knock.rally!;
    const rally = `Knock-about while you wait  ·  rally ${shots}  ·  best ${best}`;
    roundRect(ctx, cx - 330, 8, 660, 82, 12, 'rgba(10,14,26,0.88)', '#5be49b');
    if (this.stage === 'hosting') {
      text(ctx, 'ROOM CODE', cx - 304, 28, { size: 17, align: 'left', color: '#b8c0d6', weight: '700' });
      text(ctx, [...this.code].join(' '), cx - 304, 60, { size: 40, align: 'left', color: '#ffd23a', weight: '900' });
      text(ctx, `Send it to your friend${this.dots()}`, cx + 304, 34, { size: 20, align: 'right', weight: '700' });
      text(ctx, `Rally ${shots}  ·  best ${best}`, cx + 304, 64, { size: 18, align: 'right', color: '#5be49b', weight: '700' });
    } else {
      const name = BALL_TYPES[this.ball].name;
      text(ctx, this.stage === 'joining' ? 'Opponent found!' : `Looking for an opponent on ${name}${this.dots()}`, cx, 34, { size: 23, color: '#ffd23a', weight: '800' });
      text(ctx, rally, cx, 65, { size: 18, color: '#5be49b', weight: '700' });
    }
    button(ctx, this.app.input, 40, 18, 210, 60, this.app.input.touch ? 'BACK' : 'ESC  STOP WAITING', 'Escape', { size: this.app.input.touch ? 22 : 17 });
  }

  private drawMenu(ctx: CanvasRenderingContext2D): void {
    const cx = VIEW_W / 2;
    MENU.forEach((m, i) => {
      const y = 190 + i * 96;
      const sel = i === this.choice;
      roundRect(ctx, cx - 320, y - 36, 640, 72, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      text(ctx, m.label, cx, y - 6, { size: 24 });
      this.app.input.zone(cx - 320, y - 36, 640, 72, () => ((this.choice = i), this.app.input.press('Enter')));
      let sub = m.sub;
      if (i === 0 && this.counts) {
        const playing = this.counts.playing.reduce((a, b) => a + b, 0);
        const waiting = this.counts.waiting.reduce((a, b) => a + b, 0);
        sub = `${playing} playing  ·  ${waiting} waiting`;
      }
      if (i === 1) sub = `${m.sub}. You pick: ${BALL_TYPES[this.app.settings.ballIndex].name}, settings as on the settings screen`;
      text(ctx, sub, cx, y + 20, { size: 14, color: '#b8c0d6', weight: '500' });
    });
  }

  /** Quick match: each ball with how many are playing and waiting; the chosen one highlighted. */
  private drawBalls(ctx: CanvasRenderingContext2D): void {
    const cx = VIEW_W / 2;
    text(ctx, 'QUICK MATCH: pick a ball', cx, 140, {
      size: 20,
      color: '#dfe4f2',
      weight: '700',
    });
    BALL_TYPES.forEach((b, i) => {
      const y = 210 + i * 84;
      const sel = i === this.ball;
      roundRect(ctx, cx - 320, y - 32, 640, 64, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      drawBallBadge(ctx, b, cx - 280, y, 14);
      this.app.input.zone(cx - 320, y - 32, 640, 64, () => ((this.ball = i), this.app.input.press('Enter')));
      text(ctx, b.name.toUpperCase(), cx - 250, y, { size: 20, align: 'left' });
      const playing = this.counts?.playing[i] ?? 0;
      const waiting = this.counts?.waiting[i] ?? 0;
      const label = this.counts ? `${playing} playing  ·  ${waiting} waiting` : 'connecting…';
      text(ctx, label, cx + 296, y, { size: 16, align: 'right', color: waiting > 0 ? '#5be49b' : '#b8c0d6', weight: '600' });
    });
    text(ctx, 'One game, point-a-rally. You can have a knock-about while you wait. Nobody about? Make a private room and send a friend the code.', cx, 560, {
      size: 14,
      color: '#9aa4bf',
      weight: '500',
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
