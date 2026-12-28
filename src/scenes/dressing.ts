import type { Camera } from '../engine/camera';
import { ellipse, roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import type { Outfit } from '../game/player';
import { button } from '../render/button';
import { drawBackdrop } from '../render/courtRenderer';
import { OUTFIT_ROWS, USUAL, change, loadOutfit, lookOf, saveOutfit, surprise } from '../render/outfit';
import { RACQUETS } from '../render/racquet';
import { drawRig, skeletonFor } from '../render/rig';
import { BACK_KEYS, CONFIRM_KEYS, DOWN_KEYS, LEFT_KEYS, PLAYER_COLORS, RIGHT_KEYS, UP_KEYS, type App, type Scene } from './scene';

const [X, W, TOP, ROW_H, BOX] = [90, 680, 124, 47, 42];
/** The figure, turning on the spot: its feet, and its size (px/m). */
const [FX, FY, PPM] = [1010, 590, 250];
/** The portrait: its middle, radius and size (px/m). */
const [PX, PY, PR, PPP] = [1175, 170, 78, 430];
/** Looking straight at this point. */
const portrait = (cx: number, cy: number) => ({ project: (x: number, y: number, z: number) => ({ x: PX + (x - cx) * PPP, y: PY - (y - cy) * PPP + z * PPP * 0.08, scale: PPP, depth: 100 - z }) }) as unknown as Camera;
const PREVIEW = { project: (x: number, y: number, z: number) => ({ x: FX + x * PPM, y: FY - y * PPM + z * PPM * 0.12, scale: PPM, depth: 100 - z }) } as unknown as Camera;

/** The changing room: what players 1 and 2 look like. Saved as you go. */
export class DressingScene implements Scene {
  /** 0 is whose look it is; then `OUTFIT_ROWS`. */
  private row = 1;
  private player: 0 | 1 = 0;
  private outfit!: Outfit;
  private time = 0;

  constructor(
    private app: App,
    private back: () => Scene,
  ) {
    this.dress(0);
  }

  private dress(player: 0 | 1): void {
    this.player = player;
    this.outfit = loadOutfit(player) ?? { ...USUAL[player] };
  }

  private keep(o: Outfit): void {
    this.outfit = o;
    saveOutfit(this.player, o);
    this.app.sound.play('ui_move');
  }

  update(dt: number): void {
    this.time += dt;
    const inp = this.app.input;
    const n = OUTFIT_ROWS.length + 1;
    const step = (inp.wasPressed(...DOWN_KEYS) ? 1 : 0) - (inp.wasPressed(...UP_KEYS) ? 1 : 0);
    if (step) {
      this.row = (this.row + step + n) % n;
      this.app.sound.play('ui_move');
    }
    const dir = (inp.wasPressed(...RIGHT_KEYS) ? 1 : 0) - (inp.wasPressed(...LEFT_KEYS) ? 1 : 0);
    if (dir) {
      if (this.row === 0) {
        this.dress(this.player === 0 ? 1 : 0);
        this.app.sound.play('ui_move');
      } else this.keep(change(this.outfit, OUTFIT_ROWS[this.row - 1], dir as 1 | -1));
    }
    if (inp.wasPressed('KeyR')) this.keep(surprise());
    if (inp.wasPressed('KeyU')) {
      saveOutfit(this.player, null);
      this.dress(this.player);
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
    text(ctx, 'YOUR LOOK', VIEW_W / 2, 58, { size: 40, weight: '900' });
    const box = (i: number) => {
      const y = TOP + i * ROW_H;
      const sel = i === this.row;
      roundRect(ctx, X, y - BOX / 2, W, BOX, 10, sel ? 'rgba(91,228,155,0.14)' : 'rgba(255,255,255,0.05)', sel ? '#5be49b' : undefined);
      const press = (key: string) => () => ((this.row = i), inp.press(key));
      inp.zone(X, y - BOX / 2, W * 0.6, BOX, press('ArrowLeft'));
      inp.zone(X + W * 0.6, y - BOX / 2, W * 0.4, BOX, press('ArrowRight'));
      return y;
    };
    const mid = X + 430;
    const y0 = box(0);
    text(ctx, 'WHO', X + 28, y0, { size: 15, align: 'left', color: '#9aa4bf' });
    text(ctx, `◀  PLAYER ${this.player + 1}  ▶`, mid, y0, { size: 21, color: PLAYER_COLORS[this.player] });
    OUTFIT_ROWS.forEach((r, i) => {
      const y = box(i + 1);
      const at = this.outfit[r.key];
      text(ctx, r.label.toUpperCase(), X + 28, y, { size: 15, align: 'left', color: '#9aa4bf' });
      if (r.names) {
        text(ctx, `◀  ${r.names[at]}  ▶`, mid, y, { size: 20 });
        return;
      }
      const gap = 42;
      const x0 = mid - ((r.colors!.length - 1) * gap) / 2;
      r.colors!.forEach((c, k) => {
        const x = x0 + k * gap;
        if (k === at) ellipse(ctx, x, y, 18, 18, undefined, '#ffffff', 3);
        if (c) ellipse(ctx, x, y, 13, 13, c, 'rgba(255,255,255,0.35)', 1);
        else {
          ellipse(ctx, x, y, 13, 13, undefined, '#9aa4bf', 1.5);
          text(ctx, '×', x, y, { size: 18, color: '#9aa4bf' });
        }
        inp.zone(x - gap / 2, y - BOX / 2, gap, BOX, () => {
          this.row = i + 1;
          this.keep({ ...this.outfit, [r.key]: k });
        });
      });
    });

    ellipse(ctx, FX, FY, 150, 26, 'rgba(255,255,255,0.06)');
    ellipse(ctx, FX, FY, 62, 11, 'rgba(0,0,0,0.35)');
    const kit = {
      shirt: PLAYER_COLORS[this.player],
      racquet: RACQUETS[this.outfit.racquet],
      look: lookOf(this.outfit),
    };
    const still = { x: 0, z: 0, speed: 0, runPhase: 0, anim: null, lefty: this.app.settings.lefty[this.player] };
    drawRig(ctx, PREVIEW, { ...still, facing: Math.PI + 0.35 + this.time * 0.7 }, kit);
    ellipse(ctx, PX, PY, PR, PR, '#39435e', '#9aa4bf', 2);
    ctx.save();
    ctx.beginPath();
    ctx.arc(PX, PY, PR - 1, 0, Math.PI * 2);
    ctx.clip();
    const facing = Math.PI + 0.5 * Math.sin(this.time * 0.6);
    const [hx, hy, hz] = skeletonFor({ ...still, facing }).head;
    const [c, s] = [Math.cos(facing), Math.sin(facing)];
    drawRig(ctx, portrait(c * hx - s * hz, hy - 0.08 * (s * hx + c * hz)), { ...still, facing }, { ...kit, shadow: false });
    ctx.restore();

    if (inp.touch) {
      button(ctx, inp, X, 646, 200, 58, 'SURPRISE ME', 'KeyR', { size: 20 });
      button(ctx, inp, X + 216, 646, 200, 58, 'AS USUAL', 'KeyU', { size: 20 });
      button(ctx, inp, X + 432, 646, 248, 58, 'DONE', 'Escape', { primary: true });
      return;
    }
    text(ctx, '↑↓ choose  ·  ←→ change  ·  R surprise me  ·  U back to usual  ·  ESC done', VIEW_W / 2, 684, { size: 14, color: '#9aa4bf', weight: '500' });
  }
}
