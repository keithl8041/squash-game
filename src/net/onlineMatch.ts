import { mulberry32 } from '../engine/math';
import { BALL_TYPES } from '../game/ballTypes';
import { Match } from '../game/match';
import { MatchSim } from '../game/sim';
import type { MatchConfig } from './protocol';

/** The match both server and clients build from the same config, so their sims agree. */
export function createOnlineSim(config: MatchConfig, names: readonly [string, string] = ['PLAYER 1', 'PLAYER 2'], colors: readonly [string, string] = ['#3d8bff', '#ff7a2f']): MatchSim {
  const sim = new MatchSim(BALL_TYPES[config.ball], [...names], colors, [1, 1], mulberry32(config.seed), new Match(config.gamesToWin, config.scoring));
  if (sim.king && config.friends) sim.friendsOnly();
  return sim;
}
