import { Camera } from '../engine/camera';
import { text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { drawBackdrop } from '../render/courtRenderer';
import { DemoMatch } from './demo';
import { CONFIRM_KEYS, type App, type Scene } from './scene';
import { PoseLabScene } from './poseLab';
import { markTutorialSeen, tutorialSeen } from '../game/tutorial';
import { MatchScene } from './match';
import { SettingsScene } from './settings';
import { SetupScene } from './setup';

export class TitleScene implements Scene {
  private cam = new Camera();
  private time = 0;
  /** Two CPUs playing behind the title. */
  private demo: DemoMatch;

  constructor(private app: App) {
    this.cam.fit(VIEW_W, VIEW_H, { top: 40, bottom: 20, side: 40 });
    this.demo = new DemoMatch(this.cam, app.seed);
  }

  update(dt: number): void {
    this.time += dt;
    this.demo.update(dt);
    if (this.app.input.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      // The very first time, a short tutorial before the setup screen.
      if (tutorialSeen()) this.app.go(new SetupScene(this.app));
      else this.startTutorial();
    }
    if (this.app.input.wasPressed('KeyT')) this.startTutorial();
    if (this.app.input.wasPressed('KeyL')) this.app.go(new PoseLabScene(this.app));
    if (this.app.input.wasPressed('KeyO', 'PadBack')) this.app.go(new SettingsScene(this.app, () => new TitleScene(this.app)));
  }

  private startTutorial(): void {
    markTutorialSeen();
    this.app.settings.mode = 'tutorial';
    this.app.go(new MatchScene(this.app));
  }

  render(ctx: CanvasRenderingContext2D, alpha = 1): void {
    drawBackdrop(ctx, VIEW_W, VIEW_H);
    this.demo.render(ctx, alpha);
    // Dimmed enough to read the title over the rally.
    ctx.fillStyle = 'rgba(8,11,22,0.5)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text(ctx, 'BACK TO THE T', VIEW_W / 2, 250, { size: 84, weight: '900', shadow: true });
    text(ctx, 'arcade squash', VIEW_W / 2, 318, { size: 26, weight: '600', color: '#5be49b' });
    const a = 0.55 + 0.45 * Math.sin(this.time * 4);
    text(ctx, 'Press ENTER to play', VIEW_W / 2, 470, { size: 24, alpha: a });
    text(ctx, `T — tutorial  ·  O — settings  ·  L — pose lab  ·  M — sound ${this.app.sound.muted ? 'off' : 'on'}`, VIEW_W / 2, 680, { size: 13, color: '#9aa4bf', weight: '600' });
  }
}
