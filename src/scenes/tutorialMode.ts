import type { Camera } from '../engine/camera';
import { button } from '../render/button';
import { roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import type { Player } from '../game/player';
import type { SimEvent } from '../game/sim';
import { markTutorialSeen, type TutorialRunner } from '../game/tutorial';
import { drawDrillTargets } from '../render/hud';
import type { MatchMode, ModeHost } from './matchMode';
import { CONFIRM_KEYS } from './scene';
import { SetupScene } from './setup';

/** The first-run tutorial: player 1 alone with an unseen feeder, one step at a time. */
export class TutorialMode implements MatchMode {
  readonly courtTop = 76;
  readonly hideHeldBall = true;
  /** Here to teach: every guide, whatever the ball. */
  readonly guides = 3;

  constructor(
    private host: ModeHost,
    private tut: TutorialRunner,
  ) {
    markTutorialSeen();
  }

  get shown(): readonly Player[] {
    return [this.host.sim.players[0]];
  }

  update(): void {}

  onEvent(ev: SimEvent): void {
    this.tut.onEvent(ev);
    if (ev.type !== 'rallyEnd') this.host.audio.onEvent(ev, this.host.sim.players);
  }

  afterStep(dt: number): void {
    const { app, sim, effects } = this.host;
    const t = this.tut;
    t.update(dt, app.input.wasPressed(...CONFIRM_KEYS));
    const p = sim.players[0];
    for (const c of t.callouts) effects.float(p.x, 2.3, p.z, c.text, c.good ? '#5be49b' : '#ff8a7a', 22, 1.1);
    t.callouts.length = 0;
    if (t.done) {
      app.settings.mode = '1p';
      app.go(new SetupScene(app));
    }
  }

  tPlayer(): Player | undefined {
    return this.tut.wantsT() ? this.host.sim.players[0] : undefined;
  }

  drawFloor(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void {
    const spot = this.tut.target();
    if (spot) drawDrillTargets(ctx, cam, [{ ...spot, kind: 'spot' }], time);
  }

  drawHud(ctx: CanvasRenderingContext2D): void {
    const t = this.tut;
    roundRect(ctx, VIEW_W / 2 - 430, 10, 860, 92, 12, 'rgba(10,14,26,0.85)', '#5be49b');
    text(ctx, `TUTORIAL  ${t.step + 1} / ${t.count}`, VIEW_W / 2 - 410, 30, { size: 13, align: 'left', color: '#5be49b', weight: '800' });
    const inp = this.host.app.input;
    // The last step waits for you. A button, so a thumb still playing doesn't skip it.
    if (t.id === 'end' && inp.touch) button(ctx, inp, VIEW_W / 2 - 110, 114, 220, 56, 'PLAY', 'Enter', { primary: true });
    text(ctx, inp.touch ? 'pause, then quit, to skip' : 'ESC then Q to skip', VIEW_W / 2 + 410, 30, { size: 12, align: 'right', color: '#9aa4bf', weight: '600' });
    t.lines().forEach((line, i) => text(ctx, line, VIEW_W / 2, 58 + i * 26, { size: i === 0 ? 19 : 15, weight: i === 0 ? '700' : '500', color: i === 0 ? '#ffffff' : '#dfe4f2' }));
  }
}
