import { roundRect, text } from '../engine/draw';
import { VIEW_W } from '../engine/view';
import { LOW, LightMeter } from '../game/lightMeter';
import type { MatchSim, SimEvent } from '../game/sim';
import type { Effects } from '../render/effects';
import type { App } from './scene';

export const COIN_KEY = 'KeyL';
/** After the lights go, or the rally played out in the dark, someone finds a coin (s). */
const FIND_COIN = 1.3;

/** The coin meter for a match here: runs down as you play, and the loser of the last rally pays. */
export class CourtLights {
  readonly meter = new LightMeter();
  private debtor = 1;
  private finding = 0;

  constructor(private app: App, private sim: MatchSim, private effects: Effects) {}

  onEvent(ev: SimEvent): void {
    if (ev.type === 'rallyEnd' && !ev.result.replay) this.debtor = ev.result.loser;
  }

  update(dt: number): void {
    const { app, sim, meter } = this;
    const what = meter.step(dt, !sim.matchOver);
    if (what) app.sound.play('lights_clunk', { vol: what === 'out' ? 0.8 : 0.35 });
    if (what === 'out') {
      this.finding = 0;
      this.effects.float(3.2, 2.6, 4.5, 'LIGHTS!', '#ffd23a', 30, 1.6);
    }
    if (app.input.wasPressed(COIN_KEY) && meter.takes) this.pay('A COIN IN THE METER', '#ffd23a');
    else if (meter.out && sim.state !== 'rally') {
      // Any rally is played out first.
      if ((this.finding += dt) > FIND_COIN) {
        const p = sim.players[this.debtor];
        this.pay(`${p.name} PAYS FOR THE LIGHTS`, p.color);
      }
    }
  }

  private pay(line: string, color: string): void {
    this.meter.feed();
    this.finding = 0;
    this.app.sound.play('coin', { vol: 0.7 });
    this.effects.float(3.2, 2.6, 4.5, line, color, 22, 1.8);
  }

  /** The meter, under the right-hand score. */
  drawHud(ctx: CanvasRenderingContext2D): void {
    const { meter } = this;
    const inp = this.app.input;
    const [x, y, w, h] = [VIEW_W - 144, 68, 130, 48];
    const s = Math.ceil(meter.left);
    const color = meter.out ? '#ff8a7a' : s <= LOW ? '#ffb02e' : '#ffffff';
    roundRect(ctx, x, y, w, h, 10, 'rgba(10,14,26,0.78)', s <= LOW ? color : undefined);
    text(ctx, meter.out ? 'LIGHTS OUT' : `LIGHTS ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, x + w / 2, y + 17, { size: 14, color });
    text(ctx, !meter.takes ? 'meter full' : inp.touch ? 'tap: add a coin' : 'L: add a coin', x + w / 2, y + 35, { size: 11, color: '#9aa4bf', weight: '600' });
    if (inp.touch) inp.zone(x, y, w, h, COIN_KEY);
  }
}
