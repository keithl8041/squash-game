import type { Input } from '../engine/input';
import type { Rng } from '../engine/math';
import type { CpuSkill } from './ballTypes';
import { NO_INTENT, readIntent, type Bindings, type PlayerIntent } from './controls';
import { CpuController } from './cpu';
import type { CpuStyle } from './ladder';
import type { MatchSim, SimEvent } from './sim';

/**
 * Who drives a player: turns the match state into that player's intent each
 * step, and hears every sim event. A match has one per player, so nothing
 * else needs to know whether a player is a human, a CPU or the drill feeder.
 */
export interface Controller {
  readonly kind: 'human' | 'cpu' | 'idle' | 'remote';
  /** Tag drawn over the player. */
  readonly label: string;
  think(dt: number, sim: MatchSim): PlayerIntent;
  onEvent(ev: SimEvent): void;
  /** Human controllers: the keys and pad this player uses now (for prompts). */
  bindings?(): Bindings;
}

/** Keyboard or gamepad, whichever this player chose. */
export class HumanControl implements Controller {
  readonly kind = 'human';

  constructor(
    private input: Input,
    /** This player's keys and pad (read each step, so a pad plugged in mid-match works). */
    private keys: () => Bindings,
    readonly label: string,
  ) {}

  bindings(): Bindings {
    return this.keys();
  }

  think(): PlayerIntent {
    return readIntent(this.input, this.keys());
  }

  onEvent(): void {}
}

/** The CPU opponent (also the `?demo` stand-in for player 1). */
export class CpuControl implements Controller {
  readonly kind = 'cpu';
  private cpu: CpuController;

  constructor(
    private sim: MatchSim,
    private player: 0 | 1,
    skill: CpuSkill,
    rng: Rng,
    style?: CpuStyle,
    readonly label = 'CPU',
  ) {
    this.cpu = new CpuController(sim.players[player], skill, rng, style);
    this.cpu.onRallyStart();
  }

  think(dt: number): PlayerIntent {
    // Warming up, they keep to their own side.
    const spot = this.sim.warmUpSpot(this.player);
    if (spot) this.cpu.home = spot;
    return this.cpu.think(dt, this.sim.world(this.player));
  }

  onEvent(ev: SimEvent): void {
    if (ev.type === 'strike') this.cpu.onStrike(ev.player, this.sim.referee.due === ev.player);
    else if (ev.type === 'serveReady') this.cpu.onRallyStart();
  }
}

/** Stands still and never plays (the drill feeder). */
export class IdleControl implements Controller {
  readonly kind = 'idle';
  readonly label = '';

  think(): PlayerIntent {
    return NO_INTENT;
  }

  onEvent(): void {}
}

/** The other player in an online match: their inputs come from the server, not from here. */
export class RemoteControl implements Controller {
  readonly kind = 'remote';
  readonly label = 'OPP';

  think(): PlayerIntent {
    return NO_INTENT;
  }

  onEvent(): void {}
}

/** One sim step driven by the controllers; every controller hears every event. */
export function stepWith(sim: MatchSim, controllers: readonly [Controller, Controller], dt: number): SimEvent[] {
  const events = sim.step(dt, [controllers[0].think(dt, sim), controllers[1].think(dt, sim)]);
  for (const ev of events) for (const c of controllers) c.onEvent(ev);
  return events;
}
