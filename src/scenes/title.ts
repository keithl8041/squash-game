import { Camera } from '../engine/camera';
import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { DemoMatch } from './demo';
import { CONFIRM_KEYS, type App, type Scene } from './scene';
import { PoseLabScene } from './poseLab';
import { markTutorialSeen, tutorialSeen } from '../game/tutorial';
import { MatchScene } from './match';
import { HonoursScene } from './honours';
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
    if (this.app.input.wasPressed('KeyH')) this.app.go(new HonoursScene(this.app, () => new TitleScene(this.app)));
    if (this.app.input.wasPressed('KeyL')) this.app.go(new PoseLabScene(this.app));
    if (this.app.input.wasPressed('KeyO', 'PadBack')) this.app.go(new SettingsScene(this.app, () => new TitleScene(this.app)));
  }

  private startTutorial(): void {
    markTutorialSeen();
    this.app.settings.mode = 'tutorial';
    this.app.go(new MatchScene(this.app));
  }

  render(ctx: CanvasRenderingContext2D, alpha = 1): void {
    const inp = this.app.input;
    inp.clearZones();
    // Anywhere that isn't a button starts the game.
    inp.zone(-2000, -2000, 6000, 6000, 'Enter');
    this.demo.render(ctx, alpha);
    // The title itself is painted on the front wall (see the demo). Dimmed a little, to read the rest over the rally.
    ctx.fillStyle = 'rgba(8,11,22,0.22)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const a = 0.55 + 0.45 * Math.sin(this.time * 4);
    roundRect(ctx, VIEW_W / 2 - 160, 574, 320, 52, 12, 'rgba(10,14,26,0.78)');
    text(ctx, inp.touch ? 'TAP TO PLAY' : 'Press ENTER to play', VIEW_W / 2, 600, { size: 24, alpha: a });
    if (inp.touch) {
      const full = this.app.fullscreen;
      const buttons: [string, string | (() => void)][] = [['TUTORIAL', 'KeyT'], ['HONOURS', 'KeyH'], ['SETTINGS', 'KeyO'], [this.app.sound.muted ? 'SOUND OFF' : 'SOUND ON', 'Digit0'], ...(full ? [['FULL SCREEN', full] as [string, () => void]] : [])];
      const w = 200;
      const x0 = VIEW_W / 2 - (buttons.length * (w + 14) - 14) / 2;
      buttons.forEach(([label, on], i) => button(ctx, inp, x0 + i * (w + 14), 644, w, 60, label, on));
      return;
    }
    roundRect(ctx, VIEW_W / 2 - 280, 664, 560, 32, 10, 'rgba(10,14,26,0.78)');
    text(ctx, `T — tutorial  ·  H — honours board  ·  O — settings  ·  L — pose lab  ·  0 — sound ${this.app.sound.muted ? 'off' : 'on'}`, VIEW_W / 2, 680, { size: 13, color: '#9aa4bf', weight: '600' });
  }
}
