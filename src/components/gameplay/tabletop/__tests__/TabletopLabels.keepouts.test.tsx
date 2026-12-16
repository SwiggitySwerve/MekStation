/**
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import type {
  IHexCoordinate,
  IMechToken,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';

import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { coordToKey, hexesInRange } from '@/utils/gameplay/hexMath';

import {
  movementChipKeepouts,
  type ILabelMovementSource,
} from '../labelKeepouts';
import { rectsOverlap, type ILabelRect } from '../labelLayout';
import { TabletopLabels } from '../TabletopLabels';

const projection = createTabletopProjection(
  hexesInRange({ q: 0, r: 0 }, 4),
  new Map(),
  0,
);

function mech(overrides: Partial<IMechToken>): IUnitToken {
  return {
    unitType: TokenUnitType.Mech,
    unitId: 'w',
    name: 'Wolverine WVR-6R',
    designation: 'WVR-6R',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    ...overrides,
  };
}

const walk = (hex: IHexCoordinate, mpCost = 2): IMovementRangeHex => ({
  hex,
  mpCost,
  reachable: true,
  movementType: MovementType.Walk,
});

const lookupOf = (
  cells: readonly IMovementRangeHex[],
): ReadonlyMap<string, ILabelMovementSource> =>
  new Map(cells.map((movement) => [coordToKey(movement.hex), { movement }]));

/** The drawn tag rect in screen px (anchor + inner translate + plate size). */
function tagRect(
  container: HTMLElement,
  token: IUnitToken,
  scale: number,
): ILabelRect {
  const tag = container.querySelector(
    `[data-testid="tabletop-label"][data-unit-id="${token.unitId}"]`,
  )!;
  const inner = tag.querySelector(':scope > g')!;
  const [x, y] = inner
    .getAttribute('transform')!
    .match(/-?[\d.]+(?:e-?\d+)?/g)!
    .map(Number);
  const plate = inner.querySelector(':scope > rect');
  const size = Number(tag.getAttribute('data-well-size'));
  const at = projection.screen(token.position);
  return {
    x: at.x * scale + x,
    y: at.y * scale + y,
    width: plate ? Number(plate.getAttribute('width')) : size,
    height: plate ? Number(plate.getAttribute('height')) : size,
  };
}

function draw(
  tokens: readonly IUnitToken[],
  scale: number,
  movementLookup?: ReadonlyMap<string, ILabelMovementSource> | null,
) {
  return render(
    <svg>
      <TabletopLabels
        tokens={tokens}
        projection={projection}
        scale={scale}
        movementLookup={movementLookup}
      />
    </svg>,
  );
}

describe('tabletop tags keep off compact movement cost chips', () => {
  const unit = mech({});

  /** A reachable cell near the unit whose chip the plain plate covers. */
  function coveredCell(scale: number): IMovementRangeHex {
    const { container, unmount } = draw([unit], scale);
    const plain = tagRect(container, unit, scale);
    unmount();
    for (const hex of hexesInRange(unit.position, 2)) {
      const cell = walk(hex);
      const [chip] = movementChipKeepouts(
        [unit.position],
        lookupOf([cell]),
        projection.screen,
        scale,
      );
      if (chip && rectsOverlap(plain, chip)) return cell;
    }
    throw new Error('no chip under the plain plate');
  }

  it.each([1, 1.5])(
    'moves the name off the reachable chip it covered at scale %p',
    (scale) => {
      const cell = coveredCell(scale);
      const lookup = lookupOf([cell]);
      const [chip] = movementChipKeepouts(
        [unit.position],
        lookup,
        projection.screen,
        scale,
      );
      const { container } = draw([unit], scale, lookup);
      const tag = container.querySelector('[data-testid="tabletop-label"]')!;
      expect(tag.getAttribute('data-detail')).toBe('full');
      expect(rectsOverlap(tagRect(container, unit, scale), chip)).toBe(false);
      // Still click-through.
      expect(tag.getAttribute('pointer-events')).toBe('none');
    },
  );

  it('ignores the lookup when none is given (detail view)', () => {
    const scale = 1;
    const cell = coveredCell(scale);
    const a = draw([unit], scale, null).container.innerHTML;
    const b = draw([unit], scale).container.innerHTML;
    expect(a).toBe(b);
    expect(cell.reachable).toBe(true);
  });

  it('adds no keep-outs for hidden contacts', () => {
    const hidden = mech({
      unitId: 'h',
      side: GameSide.Opponent,
      fogStatus: 'hidden',
    });
    const { container } = draw([hidden], 1, lookupOf([walk({ q: 0, r: -1 })]));
    expect(
      container.querySelector('[data-testid="tabletop-label"]'),
    ).toBeNull();
  });
});

describe('movementChipKeepouts', () => {
  const screen = (hex: IHexCoordinate) => ({ x: hex.q * 100, y: hex.r * 50 });

  it('reads only reachable cells within two rings, once each, scaled', () => {
    const cells = [
      walk({ q: 0, r: -1 }),
      walk({ q: 1, r: -1 }, 12),
      walk({ q: 4, r: 0 }),
      { ...walk({ q: -1, r: 0 }), reachable: false },
    ];
    const rects = movementChipKeepouts(
      [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
      lookupOf(cells),
      screen,
      2,
    );
    expect(rects).toHaveLength(2);
    expect(rects).toContainEqual({ x: -24, y: -114, width: 48, height: 28 });
    expect(rects).toContainEqual({
      x: 200 - 29,
      y: -114,
      width: 58,
      height: 28,
    });
  });

  it('returns nothing for an empty lookup or a bad scale', () => {
    expect(
      movementChipKeepouts([{ q: 0, r: 0 }], new Map(), screen, 1),
    ).toEqual([]);
    expect(
      movementChipKeepouts(
        [{ q: 0, r: 0 }],
        lookupOf([walk({ q: 0, r: -1 })]),
        screen,
        0,
      ),
    ).toEqual([]);
  });
});
