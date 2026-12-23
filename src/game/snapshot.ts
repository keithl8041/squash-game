import type { MatchSim } from './sim';

/**
 * Everything that changes during a match, as plain JSON: ball, players,
 * referee, score, the sim's own state and the RNG. Restoring it onto a sim
 * built with the same settings puts the match back exactly where it was;
 * online play uses this to correct predictions against the server.
 */
export interface SimSnapshot {
  ball: Record<string, unknown>;
  players: [Record<string, unknown>, Record<string, unknown>];
  referee: Record<string, unknown>;
  match: Record<string, unknown>;
  sim: Record<string, unknown>;
  rng: number;
}

/** MatchSim's own changing fields (its parts are snapshotted separately). */
const SIM_FIELDS = ['state', 'stateTimer', 'matchOver', 'lastStriker', 'toss', 'tossKind', 'pressure', 'thrownFrom', 'serveSide', 'serveLean', 'blockT', 'practice', 'warmth', 'queued', 'serveT', 'bounce', 'gather', 'between', 'rallyShots'] as const;

// Handedness is how each side draws its players, not match state.
const PLAYER_SKIP = ['id', 'name', 'color', 'lefty'];

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Own data fields of an object (methods live on the prototype, so they're left out). */
function fields(o: object, skip: readonly string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (!skip.includes(k) && typeof v !== 'function') out[k] = v;
  return plain(out);
}

export function snapshot(sim: MatchSim): SimSnapshot {
  const s = sim as unknown as Record<string, unknown>;
  const own: Record<string, unknown> = {};
  for (const k of SIM_FIELDS) own[k] = s[k];
  return {
    // The ball's physics carry the warm-up (floor bounce), so they're included.
    ball: fields(sim.ball),
    // Names and colours are each side's own ("YOU" / "OPPONENT"), not match state.
    players: [fields(sim.players[0], PLAYER_SKIP), fields(sim.players[1], PLAYER_SKIP)],
    referee: fields(sim.referee),
    match: fields(sim.match),
    sim: plain(own),
    rng: sim.rng.getState(),
  };
}

/** Puts a snapshot back onto a sim made with the same ball type and players. */
export function restore(sim: MatchSim, snap: SimSnapshot): void {
  const copy = plain(snap);
  Object.assign(sim.ball, copy.ball);
  Object.assign(sim.players[0], copy.players[0]);
  Object.assign(sim.players[1], copy.players[1]);
  Object.assign(sim.referee, copy.referee);
  Object.assign(sim.match, copy.match);
  Object.assign(sim, copy.sim);
  sim.rng.setState(copy.rng);
}
