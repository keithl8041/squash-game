import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { OPTION_ROWS, cycle, saveOptions } from '../game/options';
import { drawBackdrop } from '../render/courtRenderer';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, LEFT_KEYS, RIGHT_KEYS, UP_KEYS, type App, type Scene } from './scene';

const ROW_H = 70;
const TOP = 150;

/** Options: ←→ changes, saved as you go; ESC (or ENTER) goes back. */
export class SettingsScene implements Scene {
  private row = 0;

  constructor(
    private app: App,
    private back: () => Scene,
  ) {}

  update(): void {
    const inp = this.app.input;
    const n = OPTION_ROWS.length;
    if (inp.wasPressed(...UP_KEYS)) this.row = (this.row + n - 1) % n;
    if (inp.wasPressed(...DOWN_KEYS)) this.row = (this.row + 1) % n;
    const dir = (inp.wasPressed(...RIGHT_KEYS) ? 1 : 0) - (inp.wasPressed(...LEFT_KEYS) ? 1 : 0);
    if (inp.wasPressed(...UP_KEYS, ...DOWN_KEYS)) this.app.sound.play('ui_move');
    if (dir !== 0) {
      this.app.options = cycle(this.app.options, OPTION_ROWS[this.row], dir as 1 | -1);
      this.app.sound.volume = this.app.options.volume / 10;
      saveOptions(this.app.options);
      this.app.sound.play('ui_move');
    }
    if (inp.wasPressed(...BACK_KEYS, ...CONFIRM_KEYS)) {
      this.app.sound.play('ui_back');
      this.app.go(this.back());
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, 'SETTINGS', VIEW_W / 2, 70, { size: 40, weight: '900' });
    const o = this.app.options;
    OPTION_ROWS.forEach((row, i) => {
      const y = TOP + i * ROW_H;
      const sel = i === this.row;
      roundRect(ctx, 240, y - 28, 800, 56, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      text(ctx, row.label.toUpperCase(), 280, y, { size: 16, align: 'left', color: '#9aa4bf' });
      const label = row.values.find((v) => v.value === o[row.key])?.label ?? '';
      text(ctx, `◀  ${label}  ▶`, 760, y, { size: 22 });
    });
    wrap(OPTION_ROWS[this.row].help, 100).forEach((line, i) =>
      text(ctx, line, VIEW_W / 2, TOP + OPTION_ROWS.length * ROW_H + 10 + i * 24, { size: 15, color: '#dfe4f2', weight: '500' }),
    );
    text(ctx, '↑↓ choose  ·  ←→ change  ·  saved as you go  ·  ESC back', VIEW_W / 2, 690, { size: 14, color: '#9aa4bf', weight: '500' });
  }
}

/** Splits text into lines of at most `width` characters, at spaces. */
function wrap(s: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of s.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}
