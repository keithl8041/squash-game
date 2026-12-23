import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { formatScore, loadBests, recordBest, type DrillDef } from '../game/drills';
import { drawBackdrop } from '../render/courtRenderer';
import { MatchScene } from './match';
import { BACK_KEYS, CONFIRM_KEYS, type App, type Scene } from './scene';
import { SetupScene } from './setup';

/** Drill results: the score, the best so far, and a nudge on what it measures. */
export class DrillOverScene implements Scene {
  private time = 0;
  private best: number;
  private newBest: boolean;

  constructor(
    private app: App,
    private def: DrillDef,
    private score: number,
    private max: number,
  ) {
    const bests = loadBests();
    this.newBest = recordBest(bests, def, score);
    this.best = bests[def.id] ?? score;
  }

  update(dt: number): void {
    this.time += dt;
    if (this.time < 0.5) return;
    if (this.app.input.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      this.app.go(new MatchScene(this.app));
    }
    if (this.app.input.wasPressed(...BACK_KEYS)) {
      this.app.sound.play('ui_back');
      this.app.go(new SetupScene(this.app));
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const inp = this.app.input;
    inp.clearZones();
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    const d = this.def;
    text(ctx, d.name.toUpperCase(), VIEW_W / 2, 120, { size: 52, weight: '900', shadow: true });
    text(ctx, d.blurb, VIEW_W / 2, 175, { size: 18, color: '#b8c0d6', weight: '600' });

    roundRect(ctx, VIEW_W / 2 - 260, 230, 520, 220, 16, 'rgba(255,255,255,0.06)', '#5be49b');
    text(ctx, formatScore(d, this.score, this.max), VIEW_W / 2, 320, { size: 72, weight: '900', color: '#5be49b' });
    text(ctx, d.scoring === 'time' ? 'your time' : 'your score', VIEW_W / 2, 375, { size: 16, color: '#b8c0d6', weight: '600' });
    text(ctx, this.newBest ? 'NEW BEST!' : `Best: ${formatScore(d, this.best, this.max)}`, VIEW_W / 2, 420, {
      size: 20,
      weight: '800',
      color: this.newBest ? '#ffd23a' : '#dfe4f2',
    });

    const tip = d.id === 'ghost'
      ? 'Ghosting builds the footwork: a quick push to the corner, then straight back to the T.'
      : 'Half the points are for getting back to the T. That habit wins matches.';
    text(ctx, tip, VIEW_W / 2, 510, { size: 16, color: '#dfe4f2', weight: '500' });
    if (inp.touch) {
      button(ctx, inp, VIEW_W / 2 - 330, 640, 220, 60, 'SETUP', 'Escape');
      button(ctx, inp, VIEW_W / 2 - 90, 640, 420, 60, 'again'.toUpperCase(), 'Enter', { primary: true });
    } else {
      inp.zone(0, 0, VIEW_W, VIEW_H, 'Enter');
      text(ctx, 'ENTER again  ·  ESC setup', VIEW_W / 2, 620, { size: 18, color: '#9aa4bf', weight: '600' });
    }
  }
}
