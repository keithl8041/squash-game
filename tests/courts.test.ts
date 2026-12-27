import { describe, expect, it } from 'vitest';
import { KING_PEOPLE } from '../src/game/king';
import { COURT_REPORT_MS, Courts } from '../src/net/courts';

describe('which court newcomers go to', () => {
  it('together, until a court is full; then another', () => {
    const c = new Courts(() => 0);
    const sent = Array.from({ length: KING_PEOPLE * 3 + 1 }, () => c.assign());
    for (let i = 1; i <= 3; i++) expect(sent.filter((n) => n === i)).toHaveLength(KING_PEOPLE);
    expect(sent.at(-1)).toBe(4);
  });

  it('a crowd: a thousand people at once, no court overfilled, no more courts than needed', () => {
    let now = 0;
    const c = new Courts(() => now);
    const on = new Map<number, number>();
    for (let i = 0; i < 1000; i++) {
      now += 5;
      const n = c.assign();
      on.set(n, (on.get(n) ?? 0) + 1);
      c.report(n, on.get(n)!);
    }
    expect(Math.max(...on.values())).toBe(KING_PEOPLE);
    expect(on.size).toBe(Math.ceil(1000 / KING_PEOPLE));
  });

  it('fills the busiest first, so quiet courts empty out', () => {
    const c = new Courts(() => 0);
    c.report(1, 1);
    c.report(2, 4);
    c.report(3, KING_PEOPLE);
    expect([c.assign(), c.assign(), c.assign()]).toEqual([2, 2, 1]);
  });

  it('turned away: somewhere else. Never turned up: the place goes to the next person', () => {
    let now = 0;
    const c = new Courts(() => now);
    c.report(1, 5);
    expect(c.assign(1)).toBe(2);
    c.report(1, 5);
    expect(c.assign()).toBe(1);
    expect(c.assign()).toBe(2);
    now = 11_000;
    expect(c.assign()).toBe(1);
  });

  it('a court that has gone quiet is taken to be empty, and what it knows survives a sleep', () => {
    let now = 0;
    const c = new Courts(() => now);
    c.report(1, 3);
    const woken = new Courts(() => now, new Map(JSON.parse(JSON.stringify(c.entries))));
    expect(woken.entries).toEqual(c.entries);
    now = COURT_REPORT_MS * 3;
    woken.assign();
    expect(woken.entries).toEqual([[1, { people: 0, at: now, sent: [now] }]]);
  });
});
