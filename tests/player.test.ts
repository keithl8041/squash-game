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
  it('pushes off hard, but from standing: no jump to full speed', () => {
    const { p } = setup();
    p.grantReady();
    const { p: flat } = setup();
    p.move(1 / 120, { ...NO_INTENT, mx: 1 });
    expect(p.burstT).toBeGreaterThanOrEqual(0);
    expect(p.speed()).toBeLessThan(0.5);
    for (let i = 0; i < 14; i++) p.move(1 / 120, { ...NO_INTENT, mx: 1 });
    for (let i = 0; i < 15; i++) flat.move(1 / 120, { ...NO_INTENT, mx: 1 });
    expect(p.speed()).toBeGreaterThan(flat.speed() * 1.8);
  });

  it('without the T, the first step starts from standing', () => {
    const { p } = setup();
    p.move(1 / 120, { ...NO_INTENT, mx: 1 });
    expect(p.speed()).toBeLessThan(0.5);
  });
});

describe('dive (both buttons)', () => {
  it('both buttons at once launches a dive toward the held direction', () => {
    const { p, ball } = setup();
    p.hitCheck({ mx: 1, mz: 0, hard: true, soft: true }, ball, true);
    expect(p.isDiving()).toBe(true);
    p.move(1 / 120, NO_INTENT);
    expect(p.vx).toBeGreaterThan(PLAYER.maxSpeed);
  });

  it('a second button just after the first converts the shot into a dive', () => {
    const { p, ball } = setup();
    p.hitCheck({ ...NO_INTENT, hard: true }, ball, true);
    for (let i = 0; i < 6; i++) p.move(1 / 120, NO_INTENT);
    p.hitCheck({ ...NO_INTENT, soft: true }, ball, true);
    expect(p.isDiving()).toBe(true);
  });

  it('a late second button does not', () => {
    const { p, ball } = setup();
    p.hitCheck({ ...NO_INTENT, hard: true }, ball, true);
    for (let i = 0; i < 30; i++) p.move(1 / 120, NO_INTENT);
    p.hitCheck({ ...NO_INTENT, soft: true }, ball, true);
    expect(p.isDiving()).toBe(false);
  });

  it('reaches a low ball beyond normal reach, as a loose lob', () => {
    const { p, ball } = setup();
    ball.set(2 + PLAYER.reach + 0.5, 0.3, 7);
    expect(p.hitCheck({ ...NO_INTENT, soft: true }, ball, true)).toBeNull();
    p.anim = null;
    const hit = p.hitCheck({ mx: 1, mz: 0, hard: true, soft: true }, ball, true);
    expect(hit).toMatchObject({ kind: 'lob', quality: PLAYER.diveQuality });
  });

  it('leaves the player on the floor for a while', () => {
    const { p, ball } = setup();
    p.hitCheck({ mx: -1, mz: 0, hard: true, soft: true }, ball, true);
    for (let t = 0; t < PLAYER.diveTime * 0.8; t += 1 / 120) p.move(1 / 120, { ...NO_INTENT, mx: 1 });
    expect(p.isDiving()).toBe(true);
    expect(p.speed()).toBe(0);
    for (let t = 0; t < PLAYER.diveTime * 0.3; t += 1 / 120) p.move(1 / 120, NO_INTENT);
    expect(p.isDiving()).toBe(false);
  });
});

describe('facing', () => {
  it('running straight back turns side-on, never back to the front wall', () => {
    const { p } = setup();
    for (let i = 0; i < 50; i++) p.move(1 / 120, { ...NO_INTENT, mz: 1, mx: i < 5 ? 0.3 : 0 });
    expect(Math.abs(p.facing)).toBeLessThanOrEqual(PLAYER.maxRunTurn + 1e-9);
    expect(Math.abs(p.facing)).toBeGreaterThan(0.8);
  });
});
