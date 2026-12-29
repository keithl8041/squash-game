import { Camera } from '../engine/camera';
import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_H, VIEW_W } from '../engine/view';
import { DemoMatch } from './demo';
import { BACK_KEYS, CONFIRM_KEYS, LEFT_KEYS, RIGHT_KEYS, type App, type Scene } from './scene';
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
  /** The first time you press play, it asks if you'd like the tutorial: 0 yes, 1 no; null while it isn't asking. */
  private offer: 0 | 1 | null = null;

  constructor(private app: App) {
    this.cam.fit(VIEW_W, VIEW_H, { top: 40, bottom: 20, side: 40 });
    this.demo = new DemoMatch(this.cam, app.seed);
  }

  update(dt: number): void {
    this.time += dt;
    this.demo.update(dt);
    if (this.offer !== null) {
      this.answerOffer(this.offer);
      return;
    }
    if (this.app.input.wasPressed(...CONFIRM_KEYS)) {
      this.app.sound.play('ui_select');
      if (tutorialSeen()) this.app.go(new SetupScene(this.app));
      else this.offer = 0;
    }
    if (this.app.input.wasPressed('KeyT')) this.startTutorial();
    if (this.app.input.wasPressed('KeyH')) this.app.go(new HonoursScene(this.app, () => new TitleScene(this.app)));
    if (this.app.input.wasPressed('KeyL')) this.app.go(new PoseLabScene(this.app));
    if (this.app.input.wasPressed('KeyO', 'PadBack')) this.app.go(new SettingsScene(this.app, () => new TitleScene(this.app)));
  }

  /** The tutorial offer is up, and has the keys to itself. */
  private answerOffer(picked: 0 | 1): void {
    const { input, sound } = this.app;
    if (input.wasPressed(...BACK_KEYS)) {
      // Back to the title. Not an answer, so it asks again next time.
      sound.play('ui_back');
      this.offer = null;
    } else if (input.wasPressed(...CONFIRM_KEYS)) {
      sound.play('ui_select');
      if (picked === 0) this.startTutorial();
      else {
        markTutorialSeen();
        this.app.go(new SetupScene(this.app));
      }
    } else if (input.wasPressed(...LEFT_KEYS, ...RIGHT_KEYS)) {
      sound.play('ui_move');
      this.offer = picked === 0 ? 1 : 0;
    }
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
    if (this.offer !== null) {
      this.drawOffer(ctx, this.offer);
      return;
    }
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

  private drawOffer(ctx: CanvasRenderingContext2D, picked: 0 | 1): void {
    const inp = this.app.input;
    // Only the two buttons can be tapped now.
    inp.clearZones();
    ctx.fillStyle = 'rgba(8,11,22,0.5)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const x = VIEW_W / 2 - 300;
    roundRect(ctx, x, 230, 600, 260, 16, 'rgba(10,14,26,0.95)', '#5be49b');
    text(ctx, 'First time on court?', VIEW_W / 2, 278, { size: 30, weight: '900' });
    text(ctx, 'A one-minute tutorial shows you how to move and hit.', VIEW_W / 2, 322, { size: 18, color: '#dfe4f2', weight: '500' });
    const choose = (n: 0 | 1) => () => ((this.offer = n), inp.press('Enter'));
    button(ctx, inp, x + 30, 356, 262, 60, 'SHOW ME HOW', choose(0), { primary: picked === 0 });
    button(ctx, inp, x + 308, 356, 262, 60, 'SKIP TO THE GAME', choose(1), { primary: picked === 1 });
    text(ctx, inp.touch ? 'You can play it any time from the title screen' : '←→ choose  ·  ENTER confirm  ·  ESC back  ·  or press T on the title any time', VIEW_W / 2, 454, { size: 13, color: '#9aa4bf', weight: '600' });
  }
}
