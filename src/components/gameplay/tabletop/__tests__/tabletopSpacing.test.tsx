/**
 * Two scouts sharing a screen column at a one-level step used to hide one
 * another's boots and facing dart in the live match.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IMechToken } from '@/types/gameplay';

import { HexMapDisplay } from '@/components/gameplay/HexMapDisplay/HexMapDisplay';
import { rotateMapPoint } from '@/components/gameplay/HexMapDisplay/projection';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { HEX_HEIGHT } from '@/constants/hexMap';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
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
      size={hexagonOf(2)}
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

// jsdom has no SVG getCTM(). Follow the drawn shapes back to the common
// ground layer, applying each SVG transform from right to left.
function onBoard(element: Element, x = 0, y = 0) {
  const board = screen.getByTestId('map-projection-layer');
  for (let node = element; node !== board; node = node.parentElement!) {
    const transform = node.getAttribute('transform') ?? '';
    for (const [, operation, args] of [
      ...transform.matchAll(/(\w+)\(([^)]+)\)/g),
    ].reverse()) {
      const [a, b] = args.split(/[,\s]+/).map(Number);
      if (operation === 'translate') {
        x += a;
        y += b ?? 0;
      } else if (operation === 'scale') {
        x *= a;
        y *= b ?? a;
      } else if (operation === 'rotate') {
        ({ x, y } = rotateMapPoint({ x, y }, a / 60));
      } else throw new Error('Unexpected board transform ' + transform);
    }
  }
  return { x, y };
}

function expectCentered(unit: IMechToken) {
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
  // The upper polygon lies on the hex. The lower one includes the plinth drop.
  const base = within(root)
    .getByTestId('tabletop-mech-base')
    .querySelector('polygon:last-child')!;
  const points = base
    .getAttribute('points')!
    .split(' ')
    .map((pair) => pair.split(',').map(Number));
  const midpoint = (axis: number) =>
    points.reduce((sum, point) => sum + point[axis], 0) / points.length;
  const drawn = onBoard(base, midpoint(0), midpoint(1));
  const centre = hexToPixel(unit.position);
  const hex = onBoard(
    screen.getByTestId(`tabletop-tile-${q}-${r}`),
    centre.x,
    centre.y,
  );
  expect(drawn.x).toBeCloseTo(hex.x, 6);
  expect(drawn.y).toBeCloseTo(hex.y, 6);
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
  it('keeps the rear dart on its own base when facing a unit in the foreground', () => {
    board([wasp, stinger]);
    const rear = within(screen.getByTestId('unit-token-back'));
    const dart = rear.getByTestId('tabletop-mech-wedge');
    const points = dart
      .getAttribute('points')!
      .split(' ')
      .map((p) => p.split(',').map(Number));
    // The wing and point straddle the boots. A dart on the front rim
    // would be hidden behind the next miniature's head.
    expect(points[0][1]).toBeGreaterThan(0);
    expect(points[1][1]).toBeLessThan(0);
    expectCentered(stinger);
    fireEvent.click(screen.getByTestId('projection-rotate-right'));
    const free = tabletopWedge(
      tabletopMiniature(stinger).radius,
      Facing.South + 1,
      HEX_HEIGHT / 2,
    );
    expect(dart).toHaveAttribute(
      'points',
      free.map(({ x, y }) => `${x},${y}`).join(' '),
    );
  });

  it.each([0, 1, 2, 3, 4, 5])(
    'retains the full dart and its direction inside the hex at heading %i',
    (heading) => {
      const radius = tabletopMiniature(stinger).radius;
      const axis = projectTabletopVertex(0, -1, 0, heading);
      const free = tabletopWedge(radius, heading);
      for (const clearance of [4.327, 14.327, 26.327]) {
        const points = tabletopWedge(radius, heading, clearance);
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
              p.x * normal.x + (p.y * normal.y) / (depth * depth);
            expect(distance).toBeLessThan(HEX_HEIGHT / 2);
          }
        }
      }
    },
  );

  it('centres both adjacent bases on their raised tiles through a full turn', () => {
    const click = board([wasp, stinger]);
    for (let step = 0; step <= 6; step++) {
      expect(screen.getByTestId('map-projection-layer')).toHaveAttribute(
        'data-isometric-rotation-step',
        String(step % 6),
      );
      expectCentered(stinger);
      expectCentered(wasp);
      for (const id of ['back', 'front']) {
        const root = screen.getByTestId('unit-token-' + id);
        fireEvent.click(within(root).getByTestId('tabletop-mech-model'));
        expect(click).toHaveBeenLastCalledWith(id);
      }
      if (step < 6)
        fireEvent.click(screen.getByTestId('projection-rotate-right'));
    }
  });

  it('keeps longer columns centred regardless of roster order', () => {
    const third = {
      ...stinger,
      unitId: 'third',
      position: hexNeighbors(wasp.position)[3],
    };
    board([wasp, third, stinger]);
    for (const unit of [stinger, wasp, third]) expectCentered(unit);
  });

  it('does not shift a neighbouring piece in response to a fogged position', () => {
    board([
      stinger,
      { ...wasp, fogStatus: 'lastKnown', lastKnownPosition: { q: 1, r: -1 } },
    ]);
    expectCentered(stinger);
    // An unseen neighbour must not reveal its live position by pulling
    // the visible unit's dart away from the rim.
    const rear = within(screen.getByTestId('unit-token-back'));
    const points = rear
      .getByTestId('tabletop-mech-wedge')
      .getAttribute('points')!;
    expect(Number(points.split(' ')[1].split(',')[1])).toBeGreaterThan(0);
    expect(
      within(screen.getByTestId('tabletop-tile-0-1')).queryByTestId(
        'tabletop-occupied-rim',
      ),
    ).toBeNull();
  });
});
