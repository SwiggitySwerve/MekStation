/**
 * Two scouts sharing a screen column at a one-level step used to hide one
 * another's boots and facing dart in the live match.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IMechToken } from '@/types/gameplay';

import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { HEX_HEIGHT } from '@/constants/hexMap';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import { tabletopWedge } from '../TabletopMech.base';
import { tabletopMiniature } from '../tabletopMiniature';

const stinger: IMechToken = {
  unitId: 'back',
  name: 'Stinger STG-3R',
  designation: 'STG-3R',
  unitType: TokenUnitType.Mech,
  side: GameSide.Opponent,
  weightClass: WeightClass.LIGHT,
  facing: Facing.South,
  position: { q: 0, r: 0 },
  isSelected: false,
  isDestroyed: false,
  isValidTarget: false,
};
const wasp: IMechToken = {
  ...stinger,
  unitId: 'front',
  name: 'Wasp WSP-1A',
  designation: 'WSP-1A',
  facing: Facing.Northwest,
  position: { q: 0, r: 1 },
};

function board(tokens: IMechToken[]) {
  const onTokenClick = jest.fn();
  render(
    <HexMapDisplay
      projectionMode="tabletop"
      radius={2}
      tokens={tokens}
      selectedHex={null}
      hexTerrain={[{ coordinate: wasp.position, elevation: 1, features: [] }]}
      onTokenClick={onTokenClick}
      onHexClick={jest.fn()}
      onHexHover={jest.fn()}
    />,
  );
  return onTokenClick;
}

function readOffset(unit: IMechToken) {
  const root = screen.getByTestId('unit-token-' + unit.unitId);
  const { q, r } = unit.position;
  expect(root).toHaveAttribute('data-token-map-position', q + ',' + r);
  const model = within(root).getByTestId('tabletop-mech');
  const transform = model.getAttribute('transform')!;
  const plate = screen
    .getAllByTestId('tabletop-label')
    .find((el) => el.getAttribute('data-unit-id') === unit.unitId)!;
  // The two groups share the same upright transform before tag counter-scaling.
  expect(plate.parentElement!.parentElement!.getAttribute('transform')).toBe(
    transform,
  );
  const shift = /translate\(([-.\d]+) 0\)/.exec(transform);
  return shift ? Number(shift[1]) : 0;
}

describe('adjacent miniatures', () => {
  it('keeps the rear dart above the next plateau and traces the correct tile', () => {
    board([wasp, stinger]);
    const rear = within(screen.getByTestId('unit-token-back'));
    const tip = rear.getByTestId('tabletop-mech-wedge').getAttribute('points')!;
    const points = tip.split(' ').map((p) => p.split(',').map(Number));
    const clip = rear
      .getByTestId('tabletop-mech')
      .querySelector('clipPath rect')!;
    const foreground =
      Number(clip.getAttribute('height')) + Number(clip.getAttribute('y'));
    expect(Math.max(...points.map((p) => p[1]))).toBeLessThan(foreground);
    expect(points[0][1]).toBeGreaterThan(0);
    expect(points[0][1] - points[2][1]).toBeGreaterThan(6);
    for (const id of ['0-0', '0-1']) {
      const trace = within(
        screen.getByTestId('tabletop-tile-' + id),
      ).getByTestId('tabletop-occupied-rim');
      expect(trace.closest('[pointer-events="none"]')).not.toBeNull();
    }
    expect(screen.getAllByTestId('tabletop-occupied-rim')).toHaveLength(2);
  });
  it.each([0, 1, 2, 3, 4, 5])(
    'retains the full dart and its direction inside a staggered hex at heading %i',
    (heading) => {
      const radius = tabletopMiniature(stinger).radius;
      const axis = projectTabletopVertex(0, -1, 0, heading);
      const free = tabletopWedge(radius, heading);
      for (const shift of [-13, 0, 13]) {
        for (const clearance of [4.327, 14.327, 26.327]) {
          const points = tabletopWedge(radius, heading, { clearance, shift });
          const tip = points[0];
          expect(tip.x * axis.y - tip.y * axis.x).toBeCloseTo(0, 7);
          expect(tip.x * axis.x + tip.y * axis.y).toBeGreaterThan(0);
          for (const [i, p] of points.entries()) {
            expect(p.y).toBeLessThan(clearance);
            expect(p.x - tip.x).toBeCloseTo(free[i].x - free[0].x, 7);
            expect(p.y - tip.y).toBeCloseTo(free[i].y - free[0].y, 7);
            const depth = -projectTabletopVertex(0, -1, 0, 0).y;
            for (let face = 0; face < 6; face++) {
              const normal = projectTabletopVertex(0, -1, 0, face);
              const distance =
                (p.x + shift) * normal.x + (p.y * normal.y) / (depth * depth);
              expect(distance).toBeLessThan(HEX_HEIGHT / 2);
            }
          }
        }
      }
    },
  );

  it('separates the vertical pair and keeps the bases over their own centres through a full turn', () => {
    const click = board([wasp, stinger]);
    for (let step = 0; step <= 6; step++) {
      const a = readOffset(stinger);
      const b = readOffset(wasp);
      if (step % 3 === 0) {
        expect(Math.abs(a - b)).toBeGreaterThan(22);
        expect(Math.abs(a)).toBeLessThan(tabletopMiniature(stinger).radius);
        expect(Math.abs(b)).toBeLessThan(tabletopMiniature(wasp).radius);
      } else {
        expect([a, b]).toEqual([0, 0]);
      }
      for (const id of ['back', 'front']) {
        const root = screen.getByTestId('unit-token-' + id);
        fireEvent.click(within(root).getByTestId('tabletop-mech-model'));
        expect(click).toHaveBeenLastCalledWith(id);
      }
      if (step < 6)
        fireEvent.click(screen.getByTestId('projection-rotate-right'));
    }
  });

  it('alternates through longer columns without depending on roster order', () => {
    const third = {
      ...stinger,
      unitId: 'third',
      position: hexNeighbors(wasp.position)[3],
    };
    board([wasp, third, stinger]);
    const first = readOffset(stinger);
    expect(first).not.toBe(0);
    expect(Math.sign(readOffset(wasp))).toBe(-Math.sign(first));
    expect(Math.sign(readOffset(third))).toBe(Math.sign(first));
  });

  it('does not shift a neighbouring piece in response to a fogged position', () => {
    board([
      stinger,
      { ...wasp, fogStatus: 'lastKnown', lastKnownPosition: { q: 1, r: -1 } },
    ]);
    expect(readOffset(stinger)).toBe(0);
    expect(
      within(screen.getByTestId('tabletop-tile-0-1')).queryByTestId(
        'tabletop-occupied-rim',
      ),
    ).toBeNull();
  });
});
