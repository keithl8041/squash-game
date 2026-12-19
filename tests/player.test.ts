import { describe, expect, it } from 'vitest';
import { Ball, physicsFor } from '../src/game/ball';
import { BALL_TYPES } from '../src/game/ballTypes';
import { NO_INTENT } from '../src/game/controls';
import { PLAYER, Player } from '../src/game/player';

const setup = () => {
  const p = new Player(0, 'A', '#fff');
  p.place(2, 7);
  const ball = new Ball(physicsFor(BALL_TYPES[2]));
  ball.set(5, 1, 1);
  return { p, ball };
};

describe('shot commitment (telegraph)', () => {
  it('locks the shot in at the press, not at contact', () => {
    const { p, ball } = setup();
    p.hitCheck({ mx: 0, mz: 1, hard: false, soft: true }, ball, true);
    expect(p.anim).toMatchObject({ kind: 'lob', phase: 'prep' });

    // Direction released and a different button mashed before the ball arrives.
    ball.set(2.6, 0.9, 7);
    const hit = p.hitCheck({ mx: 1, mz: 0, hard: true, soft: false }, ball, true);
    expect(hit?.kind).toBe('lob');
    expect(p.anim?.phase).toBe('swing');
  });

  it('whiffs when the ball never comes within reach', () => {
    const { p, ball } = setup();
    p.hitCheck({ ...NO_INTENT, hard: true }, ball, true);
    let hit = null;
    for (let t = 0; t <= PLAYER.bufferTime + 0.02; t += 1 / 120) {
      p.move(1 / 120, NO_INTENT);
      hit = hit ?? p.hitCheck(NO_INTENT, ball, true);
    }
    expect(hit).toBeNull();
    expect(p.anim?.phase).toBe('swing');
  });

  it('plays an overhead volley on a high ball', () => {
    const { p, ball } = setup();
    ball.set(2.6, 2.2, 7);
    const hit = p.hitCheck({ ...NO_INTENT, hard: true }, ball, true);
    expect(hit?.quality).toBe(PLAYER.overheadQuality);
  });
});

describe('split-step off the T', () => {
  it('launches the first move at burst speed', () => {
    const { p } = setup();
    p.grantReady();
    p.move(1 / 120, { ...NO_INTENT, mx: 1 });
    expect(p.speed()).toBeGreaterThan(PLAYER.maxSpeed * PLAYER.burstSpeed);
    expect(p.burstT).toBeGreaterThanOrEqual(0);
  });

  it('without the T, the first step starts from standing', () => {
    const { p } = setup();
    p.move(1 / 120, { ...NO_INTENT, mx: 1 });
    expect(p.speed()).toBeLessThan(0.5);
  });
});
