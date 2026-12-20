import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/math';
import { Ball, physicsFor } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { CpuControl } from '../src/game/controllers';
import { NO_INTENT, type PlayerIntent } from '../src/game/controls';
import { CpuController } from '../src/game/cpu';
import { PLAYER, Player } from '../src/game/player';
import { newSim, playOut } from './headless';

const DT = 1 / 120;
const press = (button: 'hard' | 'soft', held = true): PlayerIntent => ({
  ...NO_INTENT,
  [button]: true,
  hold: { hard: held && button === 'hard', soft: held && button === 'soft' },
});
const hold = (button: 'hard' | 'soft' | null): PlayerIntent => ({ ...NO_INTENT, hold: { hard: button === 'hard', soft: button === 'soft' } });

/** A player at (2, 7) and a ball rolling in toward their forehand, reaching the sweet spot after ~0.3 s. */
function incoming() {
  const p = new Player(0, 'A', '#fff');
  p.place(2, 7);
  const ball = new Ball(physicsFor(BALL_TYPES[2]));
  ball.set(2.6, 0.8, 4.6, 0, 0, 6);
  return { p, ball };
}

/** Steps the ball (no gravity worries: short run) and the player's hit check with these intents. */
function run(p: Player, ball: Ball, intentAt: (t: number) => PlayerIntent, seconds = 0.8) {
  for (let t = 0; t < seconds; t += DT) {
    p.move(DT, NO_INTENT);
    const hit = p.hitCheck(intentAt(t), ball, true);
    if (hit) return { hit, t, shown: p.anim?.shown };
    ball.step(DT, null);
  }
  return null;
}

describe('disguise: holding the shot', () => {
  it('a normal press swings at the sweet spot, as before', () => {
    const { p, ball } = incoming();
    const r = run(p, ball, (t) => (t === 0 ? press('hard') : t < 0.1 ? hold('hard') : NO_INTENT));
    expect(r?.hit.kind).toBe('drive');
    expect(r!.hit.quality).toBeGreaterThan(0.6);
  });

  it('holding the button lets the ball come; the swing waits for the release', () => {
    const first = incoming();
    const tap = run(first.p, first.ball, (t) => (t === 0 ? press('hard', false) : NO_INTENT))!;
    const { p, ball } = incoming();
    const held = run(p, ball, (t) => (t === 0 ? press('hard') : t < tap.t + 0.08 ? hold('hard') : NO_INTENT))!;
    expect(held.t).toBeGreaterThan(tap.t + 0.05);
    expect(held.hit.kind).toBe('drive');
  });

  it('a ball about to get past forces the swing even while holding', () => {
    const { p, ball } = incoming();
    const r = run(p, ball, (t) => (t === 0 ? press('hard') : hold('hard')));
    expect(r).not.toBeNull();
    expect(r!.hit.quality).toBeLessThanOrEqual(PLAYER.stretchQuality);
  });

  it('holding one button and pressing the other switches the shot late; the preparation shown stays', () => {
    const { p, ball } = incoming();
    const r = run(p, ball, (t) => {
      if (t === 0) return press('hard');
      if (t < 0.25) return hold('hard');
      return { ...press('soft'), hold: { hard: true, soft: true } };
    })!;
    expect(r.hit.kind).toBe('drop');
    expect(r.shown).toBe('drive');
    expect(r.hit.quality).toBeLessThanOrEqual(PLAYER.switchPenalty);
  });

  it('a quick tap then the other button does not switch (commitment at the press holds)', () => {
    const { p, ball } = incoming();
    const r = run(p, ball, (t) => (t === 0 ? press('hard', false) : t > 0.15 && t < 0.17 ? press('soft', false) : NO_INTENT))!;
    expect(r.hit.kind).toBe('drive');
  });
});

describe('disguise: reading it', () => {
  it('the CPU reads the preparation shown, not the real shot', () => {
    const sim = newSim(BALL_TYPES[3], mulberry32(1));
    const me = sim.players[1];
    const opp = sim.players[0];
    me.place(3.2, 5.7);
    opp.place(1.2, 6.5);
    sim.state = 'rally';
    sim.referee.onStrike(1, false);
    const skill = { ...BALL_TYPES[3].cpu, read: 1 };
    const think = (shown: 'drive' | 'drop') => {
      opp.anim = { kind: 'drop', shown, side: 1, phase: 'prep', t: 0, contactY: 1 };
      return new CpuController(me, skill, mulberry32(2)).think(DT, sim.world(1));
    };
    // Shown a drive, it heads back for the length, though the real shot is a drop.
    expect(think('drive').mz).toBeGreaterThan(0);
    expect(think('drop').mz).toBeLessThan(0);
  });

  it('sharp CPUs disguise some drops in real play', () => {
    let fakes = 0;
    const s2 = newSim(BALL_TYPES[3], mulberry32(6));
    const skill = { ...BALL_TYPES[3].cpu, disguise: 1 };
    const rng = mulberry32(7);
    playOut(s2, [new CpuControl(s2, 0, skill, rng), new CpuControl(s2, 1, skill, rng)], (ev) => {
      if (ev.type === 'strike' && (ev.kind === 'drop' || ev.kind === 'crossDrop') && s2.players[ev.player].anim?.shown?.includes('rive')) fakes++;
    });
    expect(fakes).toBeGreaterThan(3);
  });
});
