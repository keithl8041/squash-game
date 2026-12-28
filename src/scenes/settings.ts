import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { OPTION_ROWS, cycle, saveOptions, type Options } from '../game/options';
import { setRealistic } from '../render/figure';
import { drawBackdrop } from '../render/courtRenderer';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, LEFT_KEYS, RIGHT_KEYS, UP_KEYS, type App, type Scene } from './scene';

/** Closer together as there are more of them, leaving room for the help below. */
const ROW_H = Math.min(68, 440 / OPTION_ROWS.length);
const BOX = ROW_H - 6;
const TOP = 140;
/** The middle of a setting's row, px from the top. */
export const rowY = (key: keyof Options) => TOP + OPTION_ROWS.findIndex((r) => r.key === key) * ROW_H;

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
      setRealistic(this.app.options.graphics === 'real');
      saveOptions(this.app.options);
      this.app.sound.play('ui_move');
    }
    if (inp.wasPressed(...BACK_KEYS, ...CONFIRM_KEYS)) {
      this.app.sound.play('ui_back');
      this.app.go(this.back());
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    text(ctx, 'SETTINGS', VIEW_W / 2, 70, { size: 40, weight: '900' });
    const o = this.app.options;
    OPTION_ROWS.forEach((row, i) => {
      const y = TOP + i * ROW_H;
      const sel = i === this.row;
      roundRect(ctx, 240, y - BOX / 2, 800, BOX, 12, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      text(ctx, row.label.toUpperCase(), 280, y, { size: 16, align: 'left', color: '#9aa4bf' });
      const label = row.values.find((v) => v.value === o[row.key])?.label ?? '';
      text(ctx, `◀  ${label}  ▶`, 760, y, { size: 22 });
      // Tap a row's left part to go back a value, the right to go on.
      const change = (key: string) => () => ((this.row = i), inp.press(key));
      inp.zone(240, y - BOX / 2, 520, BOX, change('ArrowLeft'));
      inp.zone(760, y - BOX / 2, 280, BOX, change('ArrowRight'));
    });
    wrap(OPTION_ROWS[this.row].help, inp.touch ? 76 : 100).forEach((line, i) =>
      text(ctx, line, VIEW_W / 2, TOP + OPTION_ROWS.length * ROW_H + 6 + i * 26, { size: inp.touch ? 20 : 15, color: '#dfe4f2', weight: '500' }),
    );
    if (inp.touch) {
      button(ctx, inp, VIEW_W / 2 - 120, 648, 240, 60, 'DONE', 'Escape', { primary: true });
      return;
    }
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
