import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { randomMinefields } from '../randomMinefields';

const grid = createMinimalGrid(5);
const leftOut = [
  { q: 0, r: 0 },
  { q: 1, r: 0 },
];
const lay = (seed: number, amount: { count: number } | { share: number }) =>
  randomMinefields(grid, seed, 20, amount, leftOut);

describe('random minefields', () => {
  it('lays the same fields for the same seed and others for another', () => {
    expect(lay(3, { count: 12 })).toEqual(lay(3, { count: 12 }));
    expect(Object.keys(lay(4, { count: 12 }))).not.toEqual(
      Object.keys(lay(3, { count: 12 })),
    );
  });

  it('lays conventional fields of the asked density on the board', () => {
    const fields = lay(3, { count: 12 });
    expect(Object.keys(fields)).toHaveLength(12);
    for (const [key, field] of Object.entries(fields)) {
      expect(grid.hexes.has(key)).toBe(true);
      expect(field).toEqual({
        type: 'conventional',
        damagePerLeg: 0,
        density: 20,
        hidden: true,
        source: 'scenario',
      });
    }
  });

  it('takes a share of the free hexes and never a left-out one', () => {
    const free = grid.hexes.size - leftOut.length;
    expect(Object.keys(lay(9, { share: 0.1 }))).toHaveLength(
      Math.round(free * 0.1),
    );
    const all = lay(9, { count: 1000 });
    expect(Object.keys(all)).toHaveLength(free);
    for (const hex of leftOut) expect(all[coordToKey(hex)]).toBeUndefined();
  });
});
