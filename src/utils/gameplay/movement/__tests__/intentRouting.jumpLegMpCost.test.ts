/**
 * `jumpLegMpCost` is the one owner of a Jump leg's price: the hex distance
 * between its anchors (MegaMek 48fcb2f64 `MoveStep.java:3293`, `mp = 1`, and
 * `MoveStep.java:3382-3384`, jumping adds nothing). `routeLeg` charges a Jump
 * leg exactly that.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { IHexCoordinate, IMovementCapability } from '@/types/gameplay';

import { Facing, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { jumpLegMpCost, routeLeg } from '../intentRouting';

const jumper: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

describe('jumpLegMpCost', () => {
  it('is the hex distance between the anchors', () => {
    expect(jumpLegMpCost({ q: -3, r: -2 }, { q: -2, r: -4 })).toBe(2);
    expect(jumpLegMpCost({ q: 0, r: 0 }, { q: 2, r: -2 })).toBe(2);
    expect(jumpLegMpCost({ q: -1, r: 1 }, { q: -3, r: -2 })).toBe(5);
    expect(jumpLegMpCost(ORIGIN, ORIGIN)).toBe(0);
  });

  it('matches the price routeLeg gives every Jump leg', () => {
    const grid = createHexGrid({ radius: 6 });
    const targets: readonly IHexCoordinate[] = [
      { q: 0, r: -1 },
      { q: 1, r: -2 },
      { q: -2, r: -1 },
      { q: 3, r: 0 },
      { q: -2, r: 4 },
      { q: 5, r: -5 },
    ];
    for (const to of targets) {
      const leg = routeLeg({
        unitId: 'u',
        grid,
        from: { hex: ORIGIN, facing: Facing.North },
        to,
        mode: MovementType.Jump,
        capability: jumper,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
      });
      expect(leg?.mpCost).toBe(jumpLegMpCost(ORIGIN, to));
    }
  });
});
