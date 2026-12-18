/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import { HEX_WIDTH } from '@/constants/hexMap';
import {
  GameSide,
  MovementType,
  type IHexCoordinate,
  type IMovementRangeHex,
  type IUnitToken,
  type MapIsometricRotationStep,
} from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { createTabletopProjection } from '../tabletopProjection';
import { unitFocusHexes } from '../unitFocus';
import { buildMapViewBox, fitBoardCamera } from '../useMapInteraction.camera';
import {
  CameraFitRole,
  isClearOnlyFitHex,
} from '../useMapInteraction.focusPlacement';

const origin = { q: 0, r: 5 };
const range = Array.from({ length: 7 }, (_, i) => ({
  q: i - 3,
  r: 5 - Math.round((i - 3) / 2),
}));
const hexes = [origin, ...range, { q: 0, r: 2 }, { q: 0, r: 7 }];
const viewBox = buildMapViewBox(9);
const layers = {
  projectionMode: 'tabletop',
  isometricRotationStep: 0,
  tabletop: createTabletopProjection(hexes, new Map(), 0),
} as const;
const insets = [
  { x: 8, y: 8, width: 128, height: 46 },
  { x: 595, y: 8, width: 117, height: 46 },
  { x: 8, y: 266, width: 94, height: 46 },
  { x: 584, y: 266, width: 128, height: 46 },
];
const viewport = { width: 720, height: 320 };
const input = { hexes, layers, viewBox, viewport, insets };

it('fits the actual movement area to the screen edges without sacrificing the middle to corner buttons', () => {
  const focus = fitBoardCamera(input, 'focus')!;
  const full = fitBoardCamera({ ...input, insets: [] }, 'focus')!;
  expect(focus.rotation).toEqual(0);
  const k = viewport.height / viewBox.height;
  expect(focus.target.zoom * k * HEX_WIDTH).toBeGreaterThan(65);
  expect(focus.target.zoom).toBeCloseTo(full.target.zoom, 2);
  const positions = hexes.map((h) => {
    const point = layers.tabletop.screen(h);
    return {
      x: 360 + (point.x * focus.target.zoom + focus.target.pan.x) * k,
      y: 160 + (point.y * focus.target.zoom + focus.target.pan.y) * k,
    };
  });
  for (const p of positions) {
    expect(p.x).toBeGreaterThan(20);
    expect(p.x).toBeLessThan(700);
    expect(p.y).toBeGreaterThan(20);
    expect(p.y).toBeLessThan(300);
    expect(
      insets.some(
        (r) =>
          p.x >= r.x - 10 &&
          p.x <= r.x + r.width + 10 &&
          p.y >= r.y - 10 &&
          p.y <= r.y + r.height + 10,
      ),
    ).toBe(false);
  }
  expect(
    Math.max(...positions.map((p) => p.y)) -
      Math.min(...positions.map((p) => p.y)),
  ).toBeGreaterThan(226);
});

it('preserves the heading and brings a single unit to the centre at a useful touch scale', () => {
  const { target, rotation } = fitBoardCamera(
    {
      ...input,
      layers: { ...layers, isometricRotationStep: 5 },
      hexes: [origin],
    },
    'focus',
  )!;
  const point = createTabletopProjection(hexes, new Map(), 5).screen(origin);
  expect(rotation).toBe(5);
  expect(point.x * target.zoom + target.pan.x).toBeCloseTo(0);
  expect(point.y * target.zoom + target.pan.y).toBeCloseTo(0);
  expect(
    ((target.zoom * viewport.height) / viewBox.height) * HEX_WIDTH,
  ).toBeGreaterThan(78);
});

it('uses only the active actor’s reachable cells and never a hidden contact', () => {
  const ally = {
    unitId: 'alpha',
    side: GameSide.Player,
    position: origin,
  } as IUnitToken;
  const beta = { ...ally, unitId: 'beta', position: range[0] };
  const cells = [
    { hex: hexes[1], movementType: MovementType.Walk, reachable: true },
    { hex: hexes[2], movementType: MovementType.Run, reachable: false },
    {
      hex: hexes[3],
      reachable: false,
      movementModeOptions: [
        { movementType: MovementType.Jump, reachable: true },
      ],
    },
  ] as IMovementRangeHex[];
  const forId = (id: string) =>
    unitFocusHexes([ally, beta], id, 'alpha', cells, GameSide.Player);
  expect(forId('alpha')).toEqual([origin, hexes[1], hexes[3]]);
  expect(forId('beta')).toEqual([beta.position]);
  expect(forId('missing')).toEqual([]);
  expect(
    unitFocusHexes(
      [{ ...beta, side: GameSide.Opponent }],
      'beta',
      'alpha',
      cells,
      GameSide.Player,
    ),
  ).toEqual([]);
});

describe('a focused mover beside a teammate', () => {
  const mover = { q: -2, r: 1 };
  const neighbour = { q: -2, r: 2 };
  const board: { q: number; r: number }[] = [];
  for (let q = -9; q <= 9; q++)
    for (let r = -9; r <= 9; r++) board.push({ q, r });
  const reach = board.filter(
    (h) =>
      hexDistance(h, mover) > 0 &&
      hexDistance(h, mover) <= 3 &&
      h.q >= mover.q &&
      h.r + h.q / 2 <= mover.r + mover.q / 2,
  );
  const cells = reach.map((hex) => ({
    hex,
    movementType: MovementType.Walk,
    reachable: true,
  })) as IMovementRangeHex[];
  const atlas = {
    unitId: 'atlas',
    side: GameSide.Player,
    position: mover,
  } as IUnitToken;
  const marauder = { ...atlas, unitId: 'marauder', position: neighbour };
  // The map beside the open Orders panel on a 720x320 phone (paved-phone.png).
  const map = { width: 430, height: 320 };
  const controls = [
    { x: 8, y: 8, width: 128, height: 46 },
    { x: 305, y: 8, width: 119, height: 46 },
    { x: 8, y: 266, width: 144, height: 46 },
    { x: 297, y: 266, width: 127, height: 46 },
  ];

  it('keeps an adjacent visible ally clear of the corner controls at every heading', () => {
    const focus = unitFocusHexes(
      [atlas, marauder],
      'atlas',
      'atlas',
      cells,
      GameSide.Player,
    );
    const zoomCost: number[] = [];
    for (let step = 0; step < 6; step++) {
      const rotation = step as MapIsometricRotationStep;
      const tabletop = createTabletopProjection(board, new Map(), rotation);
      const fit = (hexes: readonly IHexCoordinate[]) =>
        fitBoardCamera(
          {
            hexes,
            layers: {
              projectionMode: 'tabletop',
              isometricRotationStep: rotation,
              tabletop,
            },
            viewBox,
            viewport: map,
            insets: controls,
          },
          'focus',
        )!;
      const { target } = fit(focus);
      const alone = fit([mover, ...reach]).target;
      const k = Math.min(
        map.width / viewBox.width,
        map.height / viewBox.height,
      );
      const at = (h: IHexCoordinate) => {
        const p = tabletop.screen(h);
        return {
          x: map.width / 2 + (p.x * target.zoom + target.pan.x) * k,
          y: map.height / 2 + (p.y * target.zoom + target.pan.y) * k,
        };
      };
      const radius = (HEX_WIDTH / 2) * target.zoom * k;
      const covered = (h: IHexCoordinate) => {
        const p = at(h);
        return controls.some(
          (r) =>
            p.x + radius > r.x &&
            p.x - radius < r.x + r.width &&
            p.y + radius > r.y &&
            p.y - radius < r.y + r.height,
        );
      };
      expect({ step, covered: covered(neighbour) }).toEqual({
        step,
        covered: false,
      });
      for (const h of [mover, ...reach]) {
        expect(covered(h)).toBe(false);
        const p = at(h);
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(map.width);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(map.height);
      }
      // The teammate never costs the destinations their touch scale.
      // The teammate never costs the destinations their touch scale, and a
      // teammate already clear of the controls costs nothing at all.
      expect(target.zoom * k * HEX_WIDTH).toBeGreaterThan(65);
      zoomCost.push(target.zoom / alone.zoom);
    }
    expect(Math.max(...zoomCost)).toBeCloseTo(1, 6);
    expect(Math.min(...zoomCost)).toBeGreaterThan(0.8);
  });

  it('adds only adjacent visible allies, and only for the acting unit', () => {
    const far = { ...atlas, unitId: 'far', position: { q: -2, r: 3 } };
    const hidden = {
      ...atlas,
      unitId: 'hidden',
      position: { q: -3, r: 2 },
      fogStatus: 'hidden',
    } as IUnitToken;
    const enemy = {
      ...atlas,
      unitId: 'enemy',
      side: GameSide.Opponent,
      position: { q: -1, r: 1 },
    };
    const tokens = [atlas, marauder, far, hidden, enemy];
    const clear = unitFocusHexes(
      tokens,
      'atlas',
      'atlas',
      cells,
      GameSide.Player,
    ).filter((h) => isClearOnlyFitHex(h));
    expect(clear).toEqual([{ ...neighbour, fitRole: CameraFitRole.Clear }]);
    expect(
      unitFocusHexes(tokens, 'marauder', 'atlas', cells, GameSide.Player),
    ).toEqual([neighbour]);
  });
});
