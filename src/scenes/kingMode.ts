import type { Camera } from '../engine/camera';
import { poly, roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import { COURT } from '../game/court';
import type { HonourId } from '../game/honours';
import { emptySeat, kingAlone, kingName } from '../game/king';
import type { Player } from '../game/player';
import type { SimEvent } from '../game/sim';
import { drawBallBadge } from '../render/hud';
import { VersusMode } from './versusMode';

const GOLD = '#ffd23a';
const ROW = 27;
/** The board, below the way out. */
const BOARD_Y = 56;

/** King of the Court: a board with the queue on it instead of two scores, and a word to you about your turn. */
export class KingMode extends VersusMode {
  private time = 0;
  private wasOn = false;

  override update(dt: number): void {
    super.update(dt);
    this.time += dt;
  }

  /** (Among friends there may be nobody in the other seat.) */
  override get shown(): readonly Player[] {
    const { sim } = this.host;
    return sim.players.filter((_, i) => !emptySeat(sim.king!, i));
  }

  /** You've been called on (the other one's on their way off). */
  private get on(): boolean {
    const k = this.host.sim.king!;
    return k.leaving !== null && k.queue[0] === this.host.you;
  }

  override afterStep(): void {
    super.afterStep();
    if (this.on && !this.wasOn) this.host.app.sound.play('ui_select');
    this.wasOn = this.on;
  }

  /** Just the reign, in King of the Court: rallies are short, and nobody wins the match. */
  protected override newHonours(): HonourId[] {
    return this.honours?.reign(this.host.sim.king!.records[this.host.you].reign) ?? [];
  }

  protected override pointLine(ev: Extract<SimEvent, { type: 'rallyEnd' }>, winner: Player): string {
    const you = winner.name === 'YOU';
    if (ev.outcome.handOut) return you ? "You're the new King!" : `New King: ${winner.name}`;
    const k = this.host.sim.king!;
    const { reign } = k.records[k.seats[winner.id]];
    return `${you ? 'You stay' : `${winner.name} stays`} on${reign > 1 ? `: ${reign} in a row` : ''}`;
  }

  override drawFloor(ctx: CanvasRenderingContext2D, cam: Camera): void {
    const { width: W, length: L, shortLineZ: S } = COURT;
    poly(ctx, [cam.project(W / 2, 0, S), cam.project(W, 0, S), cam.project(W, 0, L), cam.project(W / 2, 0, L)], 'rgba(16,22,44,0.34)');
    super.drawFloor(ctx, cam);
  }

  protected override drawScores(ctx: CanvasRenderingContext2D): void {
    const { sim, you } = this.host;
    const k = sim.king!;
    const king = 1 - sim.match.server;
    const order = [k.seats[king], k.seats[1 - king], ...k.queue];
    const alone = kingAlone(k);
    const best = k.best.reign > 0;
    roundRect(ctx, 14, BOARD_Y, 244, 44 + order.length * ROW + (best ? 24 : 0), 10, 'rgba(10,14,26,0.82)');
    drawBallBadge(ctx, sim.ballType, 36, BOARD_Y + 19, 10);
    text(ctx, 'KING OF THE COURT', 54, BOARD_Y + 19, { size: 14, align: 'left' });
    order.forEach((n, i) => {
      const y = BOARD_Y + 48 + i * ROW;
      if (k.who[n] === null) {
        text(ctx, alone ? 'waiting for a friend' : 'next one coming on', 54, y, { size: 14, align: 'left', color: '#9aa4bf', weight: '600' });
        return;
      }
      const { color } = sim.bodies[n];
      if (i < 2) roundRect(ctx, 20, y - 12, 232, 24, 6, i === 0 ? 'rgba(255,210,58,0.16)' : 'rgba(255,255,255,0.08)');
      if (i === 0) crown(ctx, 36, y);
      else text(ctx, i === 1 ? 'v' : String(i - 1), 36, y, { size: 13, color: '#9aa4bf', weight: '600' });
      text(ctx, kingName(k, n, you), 54, y, { size: 15, align: 'left', color, weight: n === you ? '900' : '700', alpha: i < 2 ? 1 : 0.85 });
      if (i === 0 && k.records[n].reign > 0) text(ctx, `${k.records[n].reign} in a row`, 244, y, { size: 13, align: 'right', color: GOLD, weight: '700' });
    });
    if (best) {
      const by = k.best.by === null ? 'someone who left' : kingName(k, k.best.by, you);
      text(ctx, `longest reign: ${k.best.reign}, ${by}`, 28, BOARD_Y + 48 + order.length * ROW, { size: 12, align: 'left', color: '#9aa4bf', weight: '600' });
    }
  }

  override drawHud(ctx: CanvasRenderingContext2D, time: number): void {
    super.drawHud(ctx, time);
    const { sim, you, app } = this.host;
    const k = sim.king!;
    const { color } = sim.bodies[you];
    if (this.on) {
      roundRect(ctx, VIEW_W / 2 - 170, 132, 340, 56, 14, 'rgba(18,24,42,0.95)', color);
      text(ctx, "YOU'RE ON!", VIEW_W / 2, 161, { size: 32 * (1 + 0.04 * Math.sin(this.time * 9)), weight: '900', color });
      return;
    }
    if (kingAlone(k)) {
      roundRect(ctx, VIEW_W - 314, 10, 300, 58, 10, 'rgba(10,14,26,0.82)', color);
      text(ctx, 'JUST YOU SO FAR', VIEW_W - 164, 30, { size: 18, color, weight: '800' });
      text(ctx, 'it starts when a friend joins', VIEW_W - 164, 52, { size: 12, color: '#dfe4f2', weight: '600' });
      return;
    }
    const place = k.queue.indexOf(you);
    const king = k.seats[1 - sim.match.server] === you;
    const [title, sub] = place < 0
      ? [king ? "YOU'RE THE KING" : 'BEAT THE KING', `${king ? 'they serve to you' : 'your serve'}  ·  no bouncing it in the dark quarter`]
      : [place === 0 ? "YOU'RE ON NEXT" : `YOU'RE ON AFTER ${place} MORE`, app.input.touch ? 'HARD claps  ·  SOFT stretches' : 'walk about  ·  hard claps  ·  soft stretches'];
    roundRect(ctx, VIEW_W - 314, 10, 300, 58, 10, 'rgba(10,14,26,0.82)', color);
    text(ctx, title, VIEW_W - 164, 30, { size: 18, color, weight: '800' });
    text(ctx, sub, VIEW_W - 164, 52, { size: 12, color: '#dfe4f2', weight: '600' });
  }
}

/** A small gold crown. */
function crown(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  [[-8, 6], [-9, -5], [-4, 0], [0, -8], [4, 0], [9, -5], [8, 6]].forEach(([dx, dy], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
  ctx.closePath();
  ctx.fill();
}
