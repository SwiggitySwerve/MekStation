/**
 * A wide map opens half a turn of 60 degrees round, so that its long sides lie
 * level and its hexes stand on a point. Everything that reads the heading has
 * to agree with what is drawn there and after each of the five turns.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import { Facing, MovementType } from '@/types/gameplay';
import { boardHexes, stepsToEdge } from '@/utils/gameplay/boardShape';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import type { MapInteractionState } from '../useMapInteraction';

import { frameOf } from '../../battlefieldPicture.geometry';
import { buildTabletopMinimapBoard } from '../../minimap/minimapTabletop';
import {
  TabletopBaseShape,
  TabletopMechBase,
  tabletopWedge,
} from '../../tabletop/TabletopMech.base';
import {
  buildTabletopWalls,
  tabletopCastShadow,
  tabletopDirectionForEdge,
  tabletopHexVertex,
  tabletopReliefEdges,
} from '../../tabletop/TabletopTile.model';
import { flatCoverPath, tabletopCoverPath } from '../CoverOverlay.geometry';
import { compactMovementChip } from '../HexCell.compactMovementChip';
import { HexMapDisplay } from '../HexMapDisplay';
import { isometricFacingSides } from '../HexMapDisplay.isometricMaterial';
import {
  deriveIsometricTerrainOcclusionInfo,
  homeHeading,
  isometricDepthKey,
  normalizeRotationStep,
  projectMapPoint,
  rotateMapPoint,
  TABLETOP_DEPTH,
} from '../projection';
import { hexToPixel } from '../renderHelpers';
import {
  createTabletopProjection,
  projectTabletopVertex,
  tabletopFrontNeighbours,
  tabletopHeadingDegrees,
} from '../tabletopProjection';
import { makeMapToken } from './mapTokens.test-helpers';
import { stubSizerFromMount } from './mapViewport.test-helpers';

const { wide: WIDE, greatWide: GREAT_WIDE, long: LONG } = RECTANGLE_SIZES;
const HOME = homeHeading(WIDE);
/** The heading a wide map opens on and its five turns. */
const HEADINGS = [0, 1, 2, 3, 4, 5].map((turn) =>
  normalizeRotationStep(HOME + turn),
);
const ORIGIN = { q: 0, r: 0 };
const AROUND = hexNeighbors(ORIGIN);
const SMALL = [ORIGIN, ...AROUND, ...AROUND.flatMap(hexNeighbors)].filter(
  (hex, i, all) =>
    all.findIndex((other) => coordToKey(other) === coordToKey(hex)) === i,
);
const raised = (...hexes: readonly (readonly [IHexCoordinate, number])[]) =>
  new Map<string, IHexTerrain>(
    hexes.map(([coordinate, elevation]) => [
      coordToKey(coordinate),
      { coordinate, elevation, features: [] },
    ]),
  );
const NO_TERRAIN = raised();
const keys = (hexes: readonly IHexCoordinate[]) => hexes.map(coordToKey).sort();
/** Where a hex lies on the screen from the middle one, in the tabletop view. */
const seen = (hex: IHexCoordinate, step: number) =>
  projectMapPoint(hexToPixel(hex), 'tabletop', step);
const pathPoints = (d: string) =>
  Array.from(d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g), ([, x, y]) => ({
    x: Number(x),
    y: Number(y),
  }));

describe.each([
  ['Wide', WIDE],
  ['great Wide', GREAT_WIDE],
])('a %s map as it opens', (_, size) => {
  it.each(['tabletop', 'topDown'] as const)(
    'has its two start rows level in %s, the own one below',
    (mode) => {
      const row = (edge: 'north' | 'south') =>
        boardHexes(size)
          .filter((hex) => stepsToEdge(size, hex, edge) === 0)
          .map((hex) =>
            projectMapPoint(hexToPixel(hex), mode, homeHeading(size)),
          );
      const [far, near] = [row('north'), row('south')];
      const middle = (points: typeof far) =>
        points.reduce((sum, { y }) => sum + y, 0) / points.length;
      for (const points of [far, near])
        for (const { y } of points)
          // The teeth of the edge are at most one row deep.
          expect(Math.abs(y - middle(points))).toBeLessThan(HEX_SIZE);
      expect(middle(near) - middle(far)).toBeGreaterThan(
        2 * size.radius * HEX_SIZE,
      );
      const xs = far.map(({ x }) => x);
      expect(Math.max(...xs) + Math.min(...xs)).toBeLessThan(2 * HEX_SIZE);
    },
  );
});

it('draws the picture of the setup level too', () => {
  const { width, height } = frameOf(boardHexes(WIDE), HOME);
  expect(width / height).toBeGreaterThan(1.8);
});

describe.each(HEADINGS)('at heading %d', (step) => {
  const below = AROUND.filter((hex) => seen(hex, step).y > 1);
  const above = AROUND.filter((hex) => seen(hex, step).y < -1);
  const level = AROUND.filter((hex) => Math.abs(seen(hex, step).y) < 1);

  it('has a hex on its point: two neighbours below, two above, two beside', () => {
    expect([below.length, above.length, level.length]).toEqual([2, 2, 2]);
  });

  it('draws a wall toward each neighbour below and no other', () => {
    const board = createTabletopProjection(SMALL, raised([ORIGIN, 1]), step);
    const walls = buildTabletopWalls({
      hex: ORIGIN,
      rotationStep: step,
      project: (x, y) => projectTabletopVertex(x, y, 0, step),
      liftOf: board.lift,
      contains: board.contains,
      rimDrop: 9,
    });
    expect(keys(walls.map(({ direction }) => AROUND[direction]))).toEqual(
      keys(below),
    );
    // Left to right and the left one lit, as at every other heading.
    const middleX = ({ points: [a, b] }: (typeof walls)[number]) => a.x + b.x;
    const right = walls.find(({ facing }) => facing === 0)!;
    const left = walls.find(({ facing }) => facing === 2)!;
    expect(middleX(left)).toBeLessThan(0);
    expect(middleX(right)).toBeGreaterThan(0);
  });

  it('draws the sides of the oblique view toward the same neighbours', () => {
    const sides = isometricFacingSides(ORIGIN, raised([ORIGIN, 2]), step);
    expect(
      keys(
        sides.map(
          ({ face }) => AROUND[tabletopDirectionForEdge(face.edgeStartIndex)],
        ),
      ),
    ).toEqual(keys(below));
    const [darker] = sides;
    const x = seen(
      AROUND[tabletopDirectionForEdge(darker!.face.edgeStartIndex)]!,
      step,
    ).x;
    expect(x).toBeGreaterThan(0);
  });

  it('casts the shade of higher ground away from the upper left light', () => {
    const shadeOf = (hex: IHexCoordinate) => {
      const board = createTabletopProjection(SMALL, raised([hex, 2]), step);
      const { contact } = tabletopReliefEdges(
        ORIGIN,
        step,
        board.lift,
        board.contains,
      );
      return tabletopCastShadow(ORIGIN, contact, step, board.lift);
    };
    const left = (hex: IHexCoordinate) => seen(hex, step).x < 0;
    expect(shadeOf(above.find(left)!)).not.toBe('');
    expect(shadeOf(level.find(left)!)).not.toBe('');
    for (const hex of below) expect(shadeOf(hex)).toBe('');
    expect(shadeOf(level.find((hex) => !left(hex))!)).toBe('');
  });

  it('draws the board from far to near', () => {
    const depth = (hex: IHexCoordinate) =>
      isometricDepthKey(hex, NO_TERRAIN, step);
    const order = [...boardHexes(WIDE)].sort((a, b) => depth(a) - depth(b));
    for (let i = 1; i < order.length; i++)
      expect(seen(order[i]!, step).y).toBeGreaterThan(
        seen(order[i - 1]!, step).y - 1e-6,
      );
    // Hexes beside each other tie, so that height decides between them.
    for (const hex of level) expect(depth(hex)).toBe(depth(ORIGIN));
    // No height lifts a hex over the row in front of it.
    const tall = raised([ORIGIN, 20]);
    for (const hex of below)
      expect(isometricDepthKey(hex, tall, step)).toBeGreaterThan(
        isometricDepthKey(ORIGIN, tall, step),
      );
  });

  it('takes high ground in the two hexes below for what hides a unit', () => {
    const hides = (hex: IHexCoordinate) =>
      deriveIsometricTerrainOcclusionInfo({
        tokens: [makeMapToken({ unitId: 'u', position: ORIGIN })],
        terrainLookup: raised([hex, 4]),
        rotationStep: step,
      }).length > 0;
    expect(AROUND.filter(hides)).toEqual(below);
  });

  it('calls the two hexes below the ones in front', () => {
    expect(keys(tabletopFrontNeighbours(ORIGIN, step))).toEqual(keys(below));
  });

  it('opens the partial cover mark upward', () => {
    const board = createTabletopProjection(SMALL, NO_TERRAIN, step);
    for (const d of [
      flatCoverPath(ORIGIN, true, step),
      tabletopCoverPath(ORIGIN, board, true),
    ]) {
      const points = pathPoints(d).map((p) => rotateMapPoint(p, step));
      expect(points).toHaveLength(3);
      // From the right over the lowest corner to the left.
      expect(points[0]!.x).toBeGreaterThan(10);
      expect(points[1]!.x).toBeCloseTo(0, 1);
      expect(points[2]!.x).toBeLessThan(-10);
      for (const { y } of points) expect(y).toBeGreaterThan(5);
      expect(points[1]!.y).toBeGreaterThan(points[0]!.y);
    }
  });

  it.each([
    ['one', 1],
    ['both', 2],
  ])('keeps a cover mark clear of higher ground: %s of the front', (_, n) => {
    const board = createTabletopProjection(
      SMALL,
      raised(...below.slice(0, n).map((hex) => [hex, 2] as const)),
      step,
    );
    const shape = pathPoints(tabletopCoverPath(ORIGIN, board, false)).map((p) =>
      projectMapPoint(p, 'tabletop', step),
    );
    expect(shape).toHaveLength(6);
    // Convex and never folded over itself.
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % 6]!;
      const c = shape[(i + 2) % 6]!;
      expect(
        (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x),
      ).toBeGreaterThan(0);
    });
    // The lifted tops in front cover what lies past their upper edges.
    for (const hex of below.slice(0, n)) {
      const top = board.screen(hex);
      const corners = Array.from({ length: 6 }, (_, k) => {
        const v = tabletopHexVertex(k);
        const p = projectMapPoint(v, 'tabletop', step);
        return { x: top.x + p.x, y: top.y + p.y };
      });
      for (const p of shape)
        expect(
          corners.some((a, i) => {
            const b = corners[(i + 1) % 6]!;
            return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0;
          }),
        ).toBe(true);
    }
  });

  it('keeps the price of a move on its own hex behind a unit', () => {
    for (const hex of below) {
      const info = {
        hex: ORIGIN,
        mpCost: 12,
        movementType: MovementType.Walk,
      } as const;
      const view = { rotationStep: step, occupied: new Set([coordToKey(hex)]) };
      const free = compactMovementChip(info, 0, 0)!;
      const { rect } = compactMovementChip(info, 0, 0, view)!;
      expect(rect.y).toBeLessThan(free.rect.y);
      for (const x of [rect.x, rect.x + rect.width]) {
        const ground = rotateMapPoint({ x, y: rect.y / TABLETOP_DEPTH }, -step);
        expect(coordToKey(pixelToHex(ground.x, ground.y))).toBe('0,0');
      }
    }
  });

  it('keeps the front marker of a unit off a higher hex in front of it', () => {
    const facing = AROUND.indexOf(below[0]!);
    const board = createTabletopProjection(SMALL, raised([below[0]!, 2]), step);
    const clearance = board.baseClearance(ORIGIN);
    expect(clearance).toBeLessThan(
      createTabletopProjection(SMALL, NO_TERRAIN, step).baseClearance(ORIGIN),
    );
    const [tip] = tabletopWedge(23, step + facing, clearance, false, true);
    // The far edge of the lifted hex runs from the lowest corner of this one to
    // the corner beside it, half as far down.
    const corner = TABLETOP_DEPTH * HEX_SIZE;
    const rise = board.lift(below[0]!) - board.lift(ORIGIN);
    const beside = Math.abs(tip!.x) / (HEX_HEIGHT / 2);
    expect(beside).toBeGreaterThan(0.1);
    expect(tip!.y).toBeLessThan(corner - rise - (beside * corner) / 2);
  });

  it('cuts the base of a unit on the side of the higher hex in front of it', () => {
    for (const higher of below) {
      const board = createTabletopProjection(SMALL, raised([higher, 2]), step);
      const { container, unmount } = render(
        <svg>
          <TabletopMechBase
            clipId="base"
            clearance={board.baseClearance(ORIGIN)}
            halves={board.halfClearances(ORIGIN)}
            radius={18}
            shape={TabletopBaseShape.Round}
            cameraSteps={step}
            rim="#fff"
            fill="#fff"
            keyline="#fff"
            selected={false}
          />
        </svg>,
      );
      const points = container
        .querySelector('clipPath polygon')!
        .getAttribute('points')!
        .split(' ')
        .map((point) => point.split(',').map(Number));
      const side = Math.sign(seen(higher, step).x);
      const reach = (sign: number) =>
        Math.max(...points.flatMap(([x, y]) => (x! * sign > 0 ? [y!] : [])));
      expect(reach(side)).toBeLessThan(reach(-side) - 10);
      unmount();
    }
  });

  it('points each facing at the hex it looks at', () => {
    AROUND.forEach((hex, facing) => {
      const { x, y } = seen(hex, step);
      const angle = (tabletopHeadingDegrees(facing, step) * Math.PI) / 180;
      expect(Math.sin(angle)).toBeCloseTo(x / Math.hypot(x, y), 8);
      expect(-Math.cos(angle)).toBeCloseTo(y / Math.hypot(x, y), 8);
    });
  });

  it('lays the locator as the board lies', () => {
    const board = createTabletopProjection(SMALL, NO_TERRAIN, step);
    for (const { hex, centre } of buildTabletopMinimapBoard(
      createTabletopProjection(SMALL, raised([below[0]!, 1]), step),
      SMALL,
    ).raised)
      expect(centre.y).toBeCloseTo(board.screen(hex).y - 12, 6);
  });
});

describe('the map of a wide battle', () => {
  const VIEWPORT = { width: 1440, height: 800 };
  let interaction: MapInteractionState;
  const open = (props: Partial<React.ComponentProps<typeof HexMapDisplay>>) =>
    render(
      <HexMapDisplay
        mapId="wide"
        size={WIDE}
        tokens={[]}
        selectedHex={null}
        projectionMode="tabletop"
        onInteractionReady={(next) => {
          interaction = next;
        }}
        {...props}
      />,
    );
  beforeEach(() => stubSizerFromMount(() => VIEWPORT));
  afterEach(() => jest.restoreAllMocks());
  const layer = () => screen.getByTestId('map-projection-layer');

  it('opens level in both views and is turned in steps of 60 degrees', () => {
    open({});
    const first = layer().getAttribute('transform');
    expect(first).toBe('scale(1 0.76) rotate(330)');
    const shown: (string | null)[] = [];
    for (let turn = 0; turn < 6; turn++) {
      act(() => interaction.rotateIsometricRight());
      shown.push(layer().getAttribute('transform'));
    }
    expect(shown).toEqual(
      [30, 90, 150, 210, 270, 330].map((to) => `scale(1 0.76) rotate(${to})`),
    );
    act(() => interaction.rotateIsometricRight());
    act(() => interaction.rotateIsometricLeft());
    expect(layer()).toHaveAttribute('transform', first);
    act(() => interaction.rotateIsometricRight());
    act(() => interaction.setProjectionMode('topDown'));
    expect(layer()).toHaveAttribute('transform', 'rotate(330)');
  });

  it.each(['wide', 'greatWide'] as const)(
    'shows the whole board at zoom 1 on %s',
    (name) => {
      open({ size: RECTANGLE_SIZES[name] });
      const { viewBox, isometricRotationStep } = interaction;
      const half = {
        x: HEX_HEIGHT / 2,
        y: HEX_SIZE * TABLETOP_DEPTH,
      };
      for (const hex of boardHexes(RECTANGLE_SIZES[name])) {
        const { x, y } = seen(hex, isometricRotationStep);
        expect(Math.abs(x) + half.x).toBeLessThanOrEqual(viewBox.width / 2);
        expect(Math.abs(y) + half.y).toBeLessThanOrEqual(viewBox.height / 2);
      }
      // And no more air than a hexagon has.
      expect(viewBox.width / viewBox.height).toBeGreaterThan(1.7);
    },
  );

  it('moves the keyboard cursor the way the arrow key points', () => {
    const onHexClick = jest.fn();
    open({ onHexClick });
    const grid = screen.getByTestId('hex-grid');
    const press = (key: string) => {
      fireEvent.keyDown(grid, { key });
      fireEvent.keyDown(grid, { key: 'Enter' });
      const [hex] = onHexClick.mock.lastCall as [IHexCoordinate];
      return seen(hex, interaction.isometricRotationStep);
    };
    for (let turn = 0; turn < 2; turn++) {
      fireEvent.keyDown(grid, { key: 'Escape' });
      const right = press('ArrowRight');
      expect(right.x).toBeCloseTo(HEX_HEIGHT, 6);
      expect(right.y).toBeCloseTo(0, 6);
      const back = press('ArrowLeft');
      expect(back.x).toBeCloseTo(0, 6);
      // Two rows up lie straight above, and the same way leads back.
      const one = press('ArrowUp');
      expect(one.y).toBeLessThan(-1);
      const two = press('ArrowUp');
      expect(two.x).toBeCloseTo(0, 6);
      expect(two.y).toBeCloseTo(2 * one.y, 6);
      expect(press('ArrowDown')).toEqual(one);
      const home = press('ArrowDown');
      expect(home.x).toBeCloseTo(0, 6);
      expect(home.y).toBeCloseTo(0, 6);
      act(() => interaction.rotateIsometricRight());
    }
  });
});

it('leaves a long map and a hexagon on the headings they had', () => {
  expect(homeHeading(LONG)).toBe(1);
  expect(homeHeading({ radius: 8, halfWidth: undefined })).toBe(0);
  // A hexside forward is straight down the screen there.
  expect(tabletopFrontNeighbours(ORIGIN, 0)).toEqual([AROUND[Facing.South]]);
});
