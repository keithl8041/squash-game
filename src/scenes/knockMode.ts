import type { Camera } from '../engine/camera';
import type { GuideLevel } from '../game/ballTypes';
import { COURT } from '../game/court';
import type { Player } from '../game/player';
import type { SimEvent } from '../game/sim';
import type { MatchMode, ModeHost } from './matchMode';

/** Your partner holds the ball this long before the first one, and before each one after (s). */
const FIRST_FEED = 1.2;
const NEXT_FEED = 0.35;

/**
 * A knock-about while you wait for an online opponent: a club member rallies
 * with you and starts each one off. No score, no serving, no referee.
 */
export class KnockMode implements MatchMode {
  readonly courtTop = 90;
  readonly hideHeldBall = false;
  /** Shots in this rally (or the one just gone), and the most so far. */
  shots = 0;
  best = 0;
  private wait = FIRST_FEED;

  constructor(private host: ModeHost) {
    const { sim } = host;
    sim.practice = true;
    sim.partner = true;
    sim.warmUp();
    sim.players[0].place(COURT.width / 2 - 1.2, COURT.shortLineZ + 0.9);
    sim.players[1].place(COURT.width / 2 + 1.2, COURT.shortLineZ + 0.9);
    sim.partnerHasBall();
  }

  get guides(): GuideLevel {
    return this.host.sim.ballType.guides;
  }

  get shown(): readonly Player[] {
    return this.host.sim.players;
  }

  update(): void {}

  onEvent(ev: SimEvent): void {
    const { audio, effects, sim } = this.host;
    if (ev.type === 'rallyEnd') {
      // Nobody's refereeing: just the ball rolling away, and another one.
      this.wait = NEXT_FEED;
      return;
    }
    audio.onEvent(ev, sim.players);
    if (ev.type === 'strike' && this.wait <= 0) {
      this.shots++;
      this.best = Math.max(this.best, this.shots);
      if (this.shots > 1 && this.shots % 10 === 0) effects.float(ev.x, ev.y + 0.6, ev.z, `${this.shots} SHOTS!`, '#5be49b', 24, 1.2);
    }
  }

  afterStep(dt: number): void {
    const { sim } = this.host;
    if (sim.state === 'rally') return;
    // Between them they fetch the ball; it always ends up with your partner.
    if (!sim.partnerReady) return;
    this.wait -= dt;
    if (this.wait <= 0) this.feed();
  }

  /** Your partner knocks one up to your side of the court, from wherever they are. */
  private feed(): void {
    const { sim } = this.host;
    const [you, partner] = sim.players;
    const { ball } = sim;
    const side = ball.x >= partner.x ? 1 : -1;
    partner.startSwing('lob', side, ball.y);
    partner.anim!.at = [ball.x, ball.y, ball.z];
    this.shots = 0;
    const xLand = you.x < COURT.width / 2 ? 1.4 : COURT.width - 1.4;
    sim.feed({ kind: 'aim', xLand, zLand: 7, ty: 2.4, err: 0.15 }, ball.x, ball.z);
  }

  tPlayer(): Player | undefined {
    const { sim } = this.host;
    return sim.players.find((p) => p.recovering && p.id === sim.lastStriker);
  }

  drawFloor(_ctx: CanvasRenderingContext2D, _cam: Camera): void {}

  /** The lobby draws the bar at the top: who we're waiting for, and the rally. */
  drawHud(): void {}
}
