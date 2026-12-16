/** @spec openspec/specs/tactical-map-interface/spec.md */
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IMovementRangeHex } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { movementChipKeepouts } from '../../tabletop/labelKeepouts';
import { compactMovementChip } from '../HexCell.compactMovementChip';
import { MovementReachBadge } from '../HexCell.movementReachBadge';
import {
  TabletopOccupiedContext,
  TabletopProjectionContext,
} from '../TabletopContext';
import {
  createTabletopProjection,
  tabletopFrontNeighbour,
} from '../tabletopProjection';

const walk = (mpCost: number, q = 0, r = 0): IMovementRangeHex => ({
  hex: { q, r },
  mpCost,
  reachable: true,
  movementType: MovementType.Walk,
});

function drawn(info: IMovementRangeHex, x: number, y: number) {
  render(
    <svg>
      <MovementReachBadge
        compact
        x={x}
        y={y}
        hex={info.hex}
        movementInfo={info}
      />
    </svg>,
  );
  const badge = screen.getByTestId(
    `hex-movement-badge-${info.hex.q}-${info.hex.r}`,
  );
  const rect = badge.querySelector('rect')!;
  const text = badge.querySelector('text')!;
  return {
    label: text.textContent,
    rect: {
      x: Number(rect.getAttribute('x')),
      y: Number(rect.getAttribute('y')),
      width: Number(rect.getAttribute('width')),
      height: Number(rect.getAttribute('height')),
    },
    textY: Number(text.getAttribute('y')),
  };
}

describe('compact movement chip owner', () => {
  it.each([
    [walk(2), 0, 0],
    [walk(12, 1, 0), 10, -4],
  ])(
    'draws the compact reach badge at the rect it reports (%#)',
    (info, x, y) => {
      const owner = compactMovementChip(info, x, y);
      const badge = drawn(info, x, y);
      expect(badge.label).toBe(owner.label);
      expect(badge.rect).toEqual(owner.rect);
      expect(badge.textY).toBe(owner.textY);
    },
  );

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'keeps the rear cost above a foreground miniature at camera step %i',
    (step) => {
      const cell = walk(3);
      const foreground = tabletopFrontNeighbour(cell.hex, step);
      const projection = createTabletopProjection(
        [cell.hex, foreground],
        new Map(),
        step,
      );
      const occupied = new Set([coordToKey(foreground)]);
      const view = (positions: ReadonlySet<string>) => (
        <TabletopProjectionContext.Provider value={projection}>
          <TabletopOccupiedContext.Provider value={positions}>
            <svg>
              <MovementReachBadge
                compact
                x={0}
                y={0}
                hex={cell.hex}
                movementInfo={cell}
              />
            </svg>
          </TabletopOccupiedContext.Provider>
        </TabletopProjectionContext.Provider>
      );
      const { rerender } = render(view(occupied));
      const badge = screen.getByTestId('hex-movement-badge-0-0');
      const top = () => Number(badge.querySelector('rect')?.getAttribute('y'));
      const bottom = top() + 14;
      // The body of the standing medium in the adjacent cell reaches ten
      // units into this tile. Leave a gap and stay within the top edge.
      expect(bottom).toBeLessThanOrEqual(-10);
      expect(top()).toBeGreaterThan(-26);
      expect(Number(badge.querySelector('text')?.getAttribute('y'))).toBe(
        top() + 10.5,
      );
      const [reserved] = movementChipKeepouts(
        [foreground],
        new Map([[coordToKey(cell.hex), { movement: cell }]]),
        projection.screen,
        1,
        { occupied, rotationStep: step },
      );
      expect(reserved.y).toBeCloseTo(projection.screen(cell.hex).y + top());
      rerender(view(new Set()));
      expect(top()).toBe(-7);
    },
  );

  it('pins the compact chip geometry: 14 high, centred, 7 px per glyph', () => {
    expect(compactMovementChip(walk(2), 0, 0)).toEqual({
      label: 'W2',
      rect: { x: -12, y: -7, width: 24, height: 14 },
      textY: 3.5,
    });
    expect(compactMovementChip(walk(12), 100, 50).rect).toEqual({
      x: 100 - 29 / 2 - 0,
      y: 43,
      width: 29,
      height: 14,
    });
  });
});
