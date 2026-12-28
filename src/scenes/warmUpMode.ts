import type { Camera } from '../engine/camera';
import { roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import type { GuideLevel } from '../game/ballTypes';
import type { Player } from '../game/player';
import type { SimEvent } from '../game/sim';
import { button } from '../render/button';
import type { MatchMode, ModeHost } from './matchMode';
import { DOWN_KEYS, UP_KEYS } from './scene';

/** How long you hit for (s), swapping sides halfway. */
export const WARM_UP = 45;
/** A rally still going when it's time gets this much longer to finish (s). */
const GRACE = 5;
/** The ball's held this long before the first one, and before each one after (s). */
const FIRST_FEED = 1;
const NEXT_FEED = 0.35;
/** The racquet spins for this long, and the answer stays up for this long (s). */
const SPIN_TIME = 1.3;
const RESULT_SHOWN = 1.6;
/** Nobody called it: it's called for them after this long (s). */
const CALL_BY = 6;

/** On to the match. Not the usual confirm keys: on a pad, A is a shot, and there's hitting to do. */
const SKIP_KEYS = ['Enter', 'NumpadEnter', 'PadBack'];

type Call = 'up' | 'down';

/**
 * Before a match: a knock-up, one player each side. A straight ball comes back
 * to you and a cross-court goes to the other player, and it really warms the
 * ball. Then a racquet's spun for the serve. ENTER (Back on a pad) skips to the match.
 */
export class WarmUpMode implements MatchMode {
  /** The same as the match's, so the court doesn't move when it starts. */
  readonly courtTop = 24;
  readonly hideHeldBall = false;
  stage: 'hit' | 'meet' | 'call' | 'spin' | 'result' = 'hit';
  /** Time spent hitting, and in this stage since (s). */
  private t = 0;
  private stageT = 0;
  private wait = FIRST_FEED;
  private swapped = false;
  private call: Call = 'up';
  private server = 0;

  constructor(private host: ModeHost) {
    host.sim.beginWarmUp();
  }

  get guides(): GuideLevel {
    return this.host.sim.ballType.guides;
  }

  get shown(): readonly Player[] {
    return this.host.sim.players;
  }

  update(dt: number): void {
    const { app, sim, audio } = this.host;
    const inp = app.input;
    if (inp.wasPressed(...SKIP_KEYS)) {
      // Straight to it: the racquet's spun without the ceremony.
      this.server = sim.rng() < 0.5 ? 0 : 1;
      this.start();
      return;
    }
    if (this.stage === 'hit') return;
    this.stageT += dt;
    if (this.stage === 'meet' && sim.met) this.go('call');
    else if (this.stage === 'call') {
      const called: Call | null = inp.wasPressed(...UP_KEYS) ? 'up' : inp.wasPressed(...DOWN_KEYS) ? 'down' : this.stageT > CALL_BY ? 'up' : null;
      if (!called) return;
      this.call = called;
      this.server = sim.rng() < 0.5 ? 0 : 1;
      sim.players[1].startAct('spinRacquet');
      audio.spin(sim.players[1]);
      this.go('spin');
    } else if (this.stage === 'spin' && this.stageT > SPIN_TIME) {
      app.sound.play('ui_select');
      this.go('result');
    } else if (this.stage === 'result' && this.stageT > RESULT_SHOWN) this.start();
  }

  private go(stage: WarmUpMode['stage']): void {
    this.stage = stage;
    this.stageT = 0;
  }

  private start(): void {
    const p = this.host.sim.players[this.server];
    this.host.effects.float(p.x, 2.3, p.z, 'TO SERVE', p.color, 22, 1.6);
    this.host.startMatch(this.server);
  }

  onEvent(ev: SimEvent): void {
    const { audio, sim } = this.host;
    // Nobody's refereeing.
    if (ev.type === 'rallyEnd') this.wait = NEXT_FEED;
    else audio.onEvent(ev, sim.players);
  }

  afterStep(dt: number): void {
    if (this.stage !== 'hit') return;
    const { sim, effects } = this.host;
    this.t += dt;
    const rally = sim.state === 'rally';
    if (!this.swapped && this.t > WARM_UP / 2 && (!rally || this.t > WARM_UP / 2 + GRACE)) {
      this.swapped = true;
      this.wait = NEXT_FEED;
      sim.swapSides();
      effects.float(3.2, 2.6, 4.5, 'SWAP SIDES', '#ffd23a', 30, 1.8);
      return;
    }
    if (this.t > WARM_UP && (!rally || this.t > WARM_UP + GRACE)) {
      sim.meetForSpin();
      this.go('meet');
      return;
    }
    if (rally || !sim.partnerReady) return;
    this.wait -= dt;
    if (this.wait <= 0) sim.knockUp();
  }

  tPlayer(): undefined {}

  drawFloor(_ctx: CanvasRenderingContext2D, _cam: Camera): void {}

  drawHud(ctx: CanvasRenderingContext2D, time: number): void {
    const { app, sim } = this.host;
    const inp = app.input;
    const them = sim.players[1].name;
    const plate = (title: string, sub: string, color = '#ffffff') => {
      roundRect(ctx, VIEW_W / 2 - 270, 34, 540, 84, 12, 'rgba(10,14,26,0.85)');
      text(ctx, title, VIEW_W / 2, 60, { size: 28, weight: '900', color });
      text(ctx, sub, VIEW_W / 2, 91, { size: 15, weight: '600', color: '#dfe4f2' });
    };
    if (this.stage === 'hit' || this.stage === 'meet') {
      const left = Math.ceil(Math.max(0, WARM_UP - this.t));
      plate(this.stage === 'meet' ? 'RACQUET SPIN' : `WARM-UP  0:${String(left).padStart(2, '0')}`, `Straight comes back to you  ·  cross-court goes to ${them}`);
      // The ball, warming up.
      roundRect(ctx, VIEW_W / 2 - 100, 107, 200, 4, 2, 'rgba(255,255,255,0.15)');
      if (sim.warmth > 0) roundRect(ctx, VIEW_W / 2 - 100, 107, Math.max(4, 200 * sim.warmth), 4, 2, sim.warmth < 0.5 ? '#6cc5ff' : '#ff9a3c');
    } else if (this.stage === 'call') {
      plate('UP OR DOWN?', `${them} is spinning the racquet: which way will the badge on the grip land?`, '#ffd23a');
      if (inp.touch) {
        button(ctx, inp, VIEW_W / 2 - 210, 132, 200, 60, 'UP', 'ArrowUp', { primary: true });
        button(ctx, inp, VIEW_W / 2 + 10, 132, 200, 60, 'DOWN', 'ArrowDown', { primary: true });
      } else {
        roundRect(ctx, VIEW_W / 2 - 130, 126, 260, 40, 10, 'rgba(10,14,26,0.85)');
        text(ctx, '↑  UP      ↓  DOWN', VIEW_W / 2, 146, { size: 20, weight: '800', alpha: 0.8 + 0.2 * Math.sin(time * 6) });
      }
    } else if (this.stage === 'spin') plate(`YOU CALLED ${this.call.toUpperCase()}`, 'Spinning…');
    else {
      const right = this.server === 0;
      const p = sim.players[this.server];
      const landed = right ? this.call : this.call === 'up' ? 'down' : 'up';
      plate(`IT'S ${landed.toUpperCase()}`, `${p.name} to serve`, p.color);
    }
    if (inp.touch) button(ctx, inp, VIEW_W - 190, 74, 170, 52, 'SKIP', 'Enter', { size: 20 });
    else {
      roundRect(ctx, VIEW_W / 2 - 110, 688, 220, 24, 8, 'rgba(10,14,26,0.78)');
      text(ctx, 'ENTER / Back: start the match', VIEW_W / 2, 700, { size: 13, color: '#dfe4f2', weight: '600' });
    }
  }
}
