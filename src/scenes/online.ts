import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { BALL_TYPES } from '../game/ballTypes';
import { isRoomCode, newRoomCode, type ServerMsg } from '../net/protocol';
import { OnlineSession } from '../net/session';
import { RoomSocket } from '../net/socket';
import { drawBackdrop } from '../render/courtRenderer';
import { drawBallBadge } from '../render/hud';
import { MatchScene } from './match';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, PLAYER_COLORS, UP_KEYS, type App, type Scene } from './scene';
import { SetupScene } from './setup';

type Stage = 'menu' | 'hosting' | 'typing' | 'joining';

export const ONLINE_ERRORS: Record<string, string> = {
  noroom: 'No room with that code. Check it with your opponent.',
  full: 'That room already has two players.',
  taken: 'That code was taken: try again.',
  closed: 'Couldn\'t reach the server. Check your connection and try again.',
  left: 'Your opponent left.',
};

/** The online lobby: create a room (and share its code) or join one by code. */
export class OnlineScene implements Scene {
  private stage: Stage = 'menu';
  private choice = 0;
  private code = '';
  private socket: RoomSocket | null = null;
  private error = '';

  constructor(
    private app: App,
    error = '',
  ) {
    this.error = error;
  }

  update(): void {
    const inp = this.app.input;
    if (inp.wasPressed(...BACK_KEYS)) {
      this.app.sound.play('ui_back');
      if (this.stage === 'menu') this.app.go(new SetupScene(this.app));
      else this.reset();
      return;
    }
    if (this.stage === 'menu') {
      if (inp.wasPressed(...UP_KEYS, ...DOWN_KEYS)) {
        this.choice = 1 - this.choice;
        this.app.sound.play('ui_move');
      }
      if (inp.wasPressed(...CONFIRM_KEYS)) {
        this.app.sound.play('ui_select');
        this.error = '';
        if (this.choice === 0) this.host();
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
      if (this.code.length === 4 && inp.wasPressed(...CONFIRM_KEYS)) {
        if (isRoomCode(this.code)) this.join();
        else this.error = ONLINE_ERRORS.noroom;
      }
    }
    if (this.socket) this.poll(this.socket);
  }

  private host(): void {
    const o = this.app.options;
    this.code = newRoomCode();
    this.socket = new RoomSocket(this.code, 'host', { ball: this.app.settings.ballIndex, gamesToWin: o.gamesToWin, scoring: o.scoring });
    this.stage = 'hosting';
  }

  private join(): void {
    this.socket = new RoomSocket(this.code, 'guest');
    this.stage = 'joining';
  }

  private reset(): void {
    this.socket?.close();
    this.socket = null;
    this.stage = 'menu';
  }

  private poll(socket: RoomSocket): void {
    for (const m of socket.take()) this.onMessage(socket, m);
    if (this.socket === socket && socket.state === 'closed') {
      this.error = ONLINE_ERRORS.closed;
      this.reset();
    }
  }

  private onMessage(socket: RoomSocket, m: ServerMsg): void {
    if (m.t === 'error') {
      if (m.reason === 'taken' && this.stage === 'hosting') {
        socket.close();
        this.host();
        return;
      }
      this.error = ONLINE_ERRORS[m.reason];
      this.socket = null;
      socket.close();
      this.stage = m.reason === 'noroom' ? 'typing' : 'menu';
    } else if (m.t === 'start') {
      const names: [string, string] = m.you === 0 ? ['YOU', 'OPPONENT'] : ['OPPONENT', 'YOU'];
      const session = new OnlineSession(m, (msg) => socket.send(msg), names, PLAYER_COLORS);
      this.socket = null;
      this.app.settings.mode = 'online';
      this.app.go(new MatchScene(this.app, { session, socket }));
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, 'PLAY ONLINE', VIEW_W / 2, 70, { size: 40, weight: '900' });
    const cx = VIEW_W / 2;
    if (this.stage === 'menu') {
      const ball = BALL_TYPES[this.app.settings.ballIndex];
      ['CREATE A ROOM', 'JOIN A ROOM'].forEach((label, i) => {
        const y = 220 + i * 100;
        const sel = i === this.choice;
        roundRect(ctx, cx - 300, y - 36, 600, 72, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
        text(ctx, label, cx, y - 6, { size: 26 });
        const sub = i === 0 ? `You pick the ball: ${ball.name} (change it on the setup screen)` : 'Type the 4-letter code your opponent gives you';
        text(ctx, sub, cx, y + 20, { size: 14, color: '#b8c0d6', weight: '500' });
      });
      drawBallBadge(ctx, ball, cx - 270, 214, 12);
    } else if (this.stage === 'hosting') {
      text(ctx, 'Your room code', cx, 200, { size: 20, color: '#b8c0d6', weight: '600' });
      this.drawCode(ctx, this.code, 280);
      const dots = '.'.repeat(1 + (Math.floor(Date.now() / 400) % 3));
      text(ctx, `Send it to your opponent. Waiting for them to join${dots}`, cx, 380, { size: 18, color: '#dfe4f2', weight: '600' });
    } else {
      text(ctx, this.stage === 'joining' ? 'Joining…' : 'Type the room code', cx, 200, { size: 20, color: '#b8c0d6', weight: '600' });
      this.drawCode(ctx, this.code.padEnd(4, '·'), 280);
      if (this.stage === 'typing') text(ctx, 'letters to type  ·  BACKSPACE to fix  ·  ENTER to join', cx, 380, { size: 16, color: '#dfe4f2', weight: '600' });
    }
    if (this.error) text(ctx, this.error, cx, 460, { size: 17, color: '#ff8a7a', weight: '700' });
    text(ctx, 'Online uses your Player 1 keys (or your gamepad)  ·  ESC back', cx, 690, { size: 14, color: '#9aa4bf', weight: '500' });
  }

  private drawCode(ctx: CanvasRenderingContext2D, code: string, y: number): void {
    [...code].forEach((c, i) => {
      const x = VIEW_W / 2 + (i - 1.5) * 90;
      roundRect(ctx, x - 36, y - 44, 72, 88, 12, 'rgba(255,255,255,0.08)', '#5be49b');
      text(ctx, c, x, y, { size: 54, weight: '900' });
    });
  }
}
