import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import type { BallType } from '../game/ballTypes';
import type { Match } from '../game/match';
import type { Player } from '../game/player';
import { drawBackdrop } from '../render/courtRenderer';
import { drawBallBadge, tControlPct } from '../render/hud';
import { MatchScene } from './match';
import { CONFIRM_KEYS, type App, type Scene } from './scene';
import { SetupScene } from './setup';

export class GameOverScene implements Scene {
  private time = 0;

  constructor(
    private app: App,
    private players: Player[],
    private match: Match,
    private ballType: BallType,
  ) {}

  update(dt: number): void {
    this.time += dt;
    if (this.time < 0.5) return;
    if (this.app.input.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      this.app.go(new MatchScene(this.app));
    }
    if (this.app.input.wasPressed('Escape')) {
      this.app.sound.play('ui_back');
      this.app.go(new SetupScene(this.app));
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    const w = this.players[this.match.winner];
    text(ctx, `${w.name} WINS`, VIEW_W / 2, 110, { size: 64, weight: '900', color: w.color, shadow: true });
    drawBallBadge(ctx, this.ballType, VIEW_W / 2 - 80, 178, 12);
    text(ctx, `${this.ballType.name} ball`, VIEW_W / 2 + 10, 178, { size: 18, color: '#b8c0d6', weight: '600' });

    text(ctx, `${this.match.scores[0]}  –  ${this.match.scores[1]}`, VIEW_W / 2, 250, { size: 56, weight: '800' });

    this.players.forEach((p, i) => {
      const x = i === 0 ? 300 : 680;
      roundRect(ctx, x, 320, 300, 200, 14, 'rgba(255,255,255,0.06)', p.color);
      text(ctx, p.name, x + 150, 352, { size: 22, color: p.color });
      const pct = tControlPct(p);
      text(ctx, pct === null ? '--' : `${Math.round(pct * 100)}%`, x + 150, 420, { size: 52, weight: '900', color: '#5be49b' });
      text(ctx, 'T control', x + 150, 462, { size: 15, color: '#b8c0d6', weight: '600' });
      text(ctx, `${p.stats.shots} shots played`, x + 150, 495, { size: 14, color: '#9aa4bf', weight: '500' });
    });

    text(ctx, 'T control = how often you were on the T when your opponent hit.', VIEW_W / 2, 570, { size: 15, color: '#dfe4f2', weight: '500' });
    text(ctx, 'ENTER rematch  ·  ESC setup', VIEW_W / 2, 650, { size: 18, color: '#9aa4bf', weight: '600' });
  }
}
