import { describe, expect, it } from 'vitest';
import { COURT } from '../src/game/court';
import { wallTitleBounds } from '../src/render/wallTitle';

describe('title on the front wall', () => {
  it.each(['tag', 'brush'] as const)('%s: fits between the tin and the out line', (style) => {
    const b = wallTitleBounds(style);
    expect(b.x0).toBeGreaterThan(0);
    expect(b.x1).toBeLessThan(COURT.width);
    expect(b.y0).toBeGreaterThan(COURT.tin);
    expect(b.y1).toBeLessThan(COURT.frontOut);
  });
});
