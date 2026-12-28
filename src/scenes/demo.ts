import type { Camera } from '../engine/camera';
import { mulberry32 } from '../engine/math';
import { BALL_TYPES } from '../game/ballTypes';
import { knockContact } from '../game/between';
import { CpuControl, stepWith, type Controller } from '../game/controllers';
import { PLAYER, type Player } from '../game/player';
import { MatchSim } from '../game/sim';
import { drawBackGlass, drawCourt } from '../render/courtRenderer';
import { predictContact } from '../render/contact';
import { drawBall, drawPlayer, drawShadows, hidesBall, readyPlayers, type PlayerView } from '../render/entityRenderer';
import { Clubhouse } from '../render/clubhouse';
import { drawWallTitle } from '../render/wallTitle';
import { memberAt, newOpponents } from '../render/looks';
import { CourtWear } from '../render/wear';
import { PLAYER_COLORS } from './scene';

/**
 * Two CPUs playing on the title screen: the yellow-ball and double-yellow
 * players, so the rallies are long. Silent, no HUD, and a new match (new
 * ball level, new seed) whenever one finishes.
 */
export class DemoMatch {
  private sim!: MatchSim;
  private cpus!: [Controller, Controller];
  private wear: CourtWear;
  private club: Clubhouse;
  private time = 0;
  private count = 0;
  private sweated = new Set<Player>();

  constructor(
    private readonly cam: Camera,
    private readonly seed = Date.now() & 0xffffffff,
  ) {
    this.wear = new CourtWear(cam);
    this.club = new Clubhouse(cam);
    this.start();
  }

  private start(): void {
    const rng = mulberry32((this.seed + this.count * 7919) >>> 0);
    const type = BALL_TYPES[2 + (this.count % 2)];
    this.count++;
    newOpponents();
    this.sim = new MatchSim(type, ['CPU', 'CPU'], PLAYER_COLORS, [type.cpu.aimError, type.cpu.aimError], rng);
    this.sim.players.forEach((p, i) => (p.manner = memberAt(i)));
    this.cpus = [new CpuControl(this.sim, 0, type.cpu, rng), new CpuControl(this.sim, 1, type.cpu, rng)];
  }

  update(dt: number): void {
    this.time += dt;
    this.wear.update(dt);
    this.club.update(dt);
    for (const ev of stepWith(this.sim, this.cpus, dt)) {
      if (ev.type === 'ball') this.wear.hit(ev.e);
      else if (ev.type === 'rallyEnd' && !ev.result.replay) this.club.cheer(ev.result.winner === 0 ? 0 : 1, ev.outcome.gameWon);
    }
    for (const p of this.sim.players) {
      if (!p.dive) this.sweated.delete(p);
      else if (p.dive.t >= PLAYER.diveSlide * 0.6 && !this.sweated.has(p)) {
        this.sweated.add(p);
        this.wear.sweat(p.x + p.dive.dx * 0.35, p.z + p.dive.dz * 0.35, p.dive.dx, p.dive.dz);
      }
    }
    if (this.sim.matchOver && this.sim.stateTimer <= 0) this.start();
  }

  render(ctx: CanvasRenderingContext2D, alpha: number): void {
    const { ball, players, ballType } = this.sim;
    this.club.draw(ctx);
    drawCourt(ctx, this.cam, { tColor: null, time: this.time });
    this.wear.drawWalls(ctx);
    drawWallTitle(ctx, this.cam);
    this.wear.drawFloor(ctx);
    const views = players.map((p): PlayerView => ({ p, label: '', showTCue: false, watch: ball, contact: p.anim?.phase === 'prep' && !p.dive ? knockContact(this.sim.between, p) ?? predictContact(ball, this.sim.referee, p) : null }));
    readyPlayers(ctx, this.cam, views, alpha, this.time);
    drawShadows(ctx, this.cam, players, ball, alpha);
    const items: { z: number; draw: () => void }[] = [
      { z: ball.z, draw: () => drawBall(ctx, this.cam, ball, ballType, alpha, false) },
      ...views.map((v) => ({ z: v.p.z, draw: () => drawPlayer(ctx, this.cam, v, alpha, this.time, hidesBall(this.cam, v.p, ball, alpha)) })),
    ];
    items.sort((a, b) => a.z - b.z);
    for (const it of items) it.draw();
    if (!(ball.held && this.sim.state === 'point')) drawBall(ctx, this.cam, ball, ballType, alpha, true);
    drawBackGlass(ctx, this.cam);
  }
}
