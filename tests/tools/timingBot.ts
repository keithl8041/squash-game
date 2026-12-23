import { gaussian, type Rng } from '../../src/engine/math';
import type { CpuSkill } from '../../src/game/ballTypes';
import { CpuControl, type Controller } from '../../src/game/controllers';
import type { PlayerIntent } from '../../src/game/controls';
import type { MatchSim, SimEvent } from '../../src/game/sim';
import { arrivals, nearest, windows } from '../../src/game/timing';

export type Aim = 'early' | 'on' | 'late';

/** Moves like a CPU, but plays with timing control: aims for a window, with a human's wobble (s, s.d.). */
export class TimingBot implements Controller {
  readonly kind = 'cpu';
  readonly label = 'T';
  private cpu: CpuControl;
  private target: { aim: Aim; at: number; soft: boolean } | null = null;
  /** What each shot was aimed at. */
  aimed: Aim | null = null;

  constructor(private sim: MatchSim, private player: 0 | 1, skill: CpuSkill, private rng: Rng, private wobble: number, private pick: () => Aim) {
    this.cpu = new CpuControl(sim, player, skill, rng);
    sim.players[player].timed = true;
  }

  think(dt: number): PlayerIntent {
    const p = this.sim.players[this.player];
    // The CPU's feet, without it noticing the racket going back.
    const anim = p.anim;
    if (anim?.auto) p.anim = null;
    const h = this.cpu.think(dt);
    p.anim = anim;
    if (this.sim.state !== 'rally') return h;
    h.hard = h.soft = false;
    delete h.shotDir;
    const n = nearest(arrivals(this.sim.ball, this.sim.referee, p).filter((a) => a.d < p.reach()));
    if (!n || (p.anim && !p.anim.auto)) return h;
    if (!this.target) {
      const w = windows(p.assist);
      const aim = this.pick();
      const mid = aim === 'on' ? 0 : aim === 'early' ? -w.on - w.early / 2 : w.on + w.late / 2;
      this.target = { aim, at: mid + gaussian(this.rng) * this.wobble, soft: this.rng() < 0.25 };
    }
    if (n.off >= this.target.at) {
      this.aimed = this.target.aim;
      if (this.target.soft) h.soft = true;
      else h.hard = true;
      this.target = null;
    }
    return h;
  }

  onEvent(ev: SimEvent): void {
    this.cpu.onEvent(ev);
    if (ev.type === 'strike' || ev.type === 'serveReady') this.target = null;
  }
}
