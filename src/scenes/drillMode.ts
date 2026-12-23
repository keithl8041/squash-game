import type { Camera } from '../engine/camera';
import type { DrillRunner } from '../game/drills';
import type { Player } from '../game/player';
import type { SimEvent } from '../game/sim';
import { drawDrillHud, drawDrillTargets } from '../render/hud';
import { DrillOverScene } from './drillOver';
import type { MatchMode, ModeHost } from './matchMode';

/** After the last rep, linger this long before the results. */
const END_DELAY = 1.2;

/** A coaching drill: player 1 alone, an unseen feeder, scored by the DrillRunner. */
export class DrillMode implements MatchMode {
  readonly courtTop = 76;
  readonly hideHeldBall = true;
  /** Here to teach: every guide, whatever the ball. */
  readonly guides = 3;
  private ended = 0;

  constructor(
    private host: ModeHost,
    private drill: DrillRunner,
  ) {}

  get shown(): readonly Player[] {
    return [this.host.sim.players[0]];
  }

  update(): void {}

  onEvent(ev: SimEvent): void {
    this.drill.onEvent(ev);
    // The feeder's rallies end with a call every ball; keep drills quiet.
    if (ev.type !== 'rallyEnd') this.host.audio.onEvent(ev, this.host.sim.players);
  }

  afterStep(dt: number): void {
    const { app, sim, effects } = this.host;
    const d = this.drill;
    d.update(dt);
    const p = sim.players[0];
    for (const c of d.callouts) effects.float(p.x, 2.3, p.z, c.text, c.good ? '#5be49b' : '#ff8a7a', 22, 1.0);
    d.callouts.length = 0;
    if (d.done) {
      this.ended += dt;
      if (this.ended > END_DELAY) app.go(new DrillOverScene(app, d.def, d.score, d.maxScore));
    }
  }

  tPlayer(): Player | undefined {
    return this.drill.wantsT() ? this.host.sim.players[0] : undefined;
  }

  drawFloor(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void {
    drawDrillTargets(ctx, cam, this.drill.targets(), time);
  }

  drawHud(ctx: CanvasRenderingContext2D): void {
    drawDrillHud(ctx, this.drill, this.host.sim.ballType);
  }
}
