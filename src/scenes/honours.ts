import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { board, type BoardLine } from '../game/honours';
import { button } from '../render/button';
import { drawBackdrop } from '../render/courtRenderer';
import { BACK_KEYS, CONFIRM_KEYS, type App, type Scene } from './scene';

const GOLD = '#e8c25a';
const FADED = '#b0935a';
const [X, Y, W, H] = [170, 40, 940, 580];

/** The honours board, close up. */
export class HonoursScene implements Scene {
  private lines: BoardLine[] = board();

  constructor(private app: App, private back: () => Scene) {}

  update(): void {
    if (!this.app.input.wasPressed(...BACK_KEYS, ...CONFIRM_KEYS)) return;
    this.app.sound.play('ui_back');
    this.app.go(this.back());
  }

  render(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    // Dark varnished wood in a lighter frame.
    roundRect(ctx, X, Y, W, H, 10, '#7a5236');
    roundRect(ctx, X + 14, Y + 14, W - 28, H - 28, 4, '#3a2219');
    for (let i = 1; i < 7; i++) roundRect(ctx, X + 14, Y + 14 + i * 79, W - 28, 1.5, 0, 'rgba(0,0,0,0.25)');
    text(ctx, 'BURBAGE SQUASH CLUB', VIEW_W / 2, Y + 52, { size: 17, color: FADED, weight: '700' });
    text(ctx, 'HONOURS', VIEW_W / 2, Y + 88, { size: 40, color: GOLD, weight: '900' });
    this.lines.forEach((l, i) => {
      const y = Y + 156 + i * 82;
      const color = l.yours ? '#ffe28a' : GOLD;
      text(ctx, l.honour.title.toUpperCase(), X + 50, y, { size: 15, align: 'left', color: FADED, weight: '700' });
      text(ctx, l.name, X + 50, y + 27, { size: 25, align: 'left', color, weight: l.yours ? '900' : '700' });
      text(ctx, l.figure, X + W - 50, y + 27, { size: 23, align: 'right', color, weight: '700' });
      text(ctx, l.yours ? l.when : l.honour.how, X + W - 50, y, { size: 14, align: 'right', color: FADED, weight: '500' });
    });
    if (inp.touch) button(ctx, inp, VIEW_W / 2 - 120, 645, 240, 60, 'DONE', 'Escape', { primary: true });
    else text(ctx, 'Do better, and your name goes up  ·  ESC back', VIEW_W / 2, 662, { size: 15, color: '#9aa4bf', weight: '500' });
  }
}
