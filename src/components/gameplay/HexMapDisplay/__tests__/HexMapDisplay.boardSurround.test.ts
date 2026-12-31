import type { IHexTerrain, MapIsometricRotationStep } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';

import { surfaceKindFor } from '../../tabletop/TabletopTile.surface';
import {
  BOARD_SURROUND_RING_COUNT,
  boardBoundaryLoops,
  boardSurroundCells,
  boardSurroundCoverRect,
  boardSurroundHexPath,
  boardSurroundTile,
} from '../HexMapDisplay.boardSurround';
import { projectMapPoint } from '../projection';
import { generateHexesInRadius } from '../renderHelpers';

function lookupOf(
  terrain: readonly IHexTerrain[],
): ReadonlyMap<string, IHexTerrain> {
  return new Map(terrain.map((t) => [coordToKey(t.coordinate), t]));
}

function boardTerrain(
  radius: number,
  featuresFor: (q: number, r: number) => IHexTerrain['features'],
): IHexTerrain[] {
  return generateHexesInRadius(radius).map(({ q, r }) => ({
    coordinate: { q, r },
    elevation: 0,
    features: featuresFor(q, r),
  }));
}

describe('boardBoundaryLoops', () => {
  it.each([0, 1, 4])(
    'traces radius %i as one closed loop of outer hex sides',
    (radius) => {
      const hexes = generateHexesInRadius(radius);
      const board = new Set(hexes.map(coordToKey));
      const loops = boardBoundaryLoops(hexes);
      expect(loops).toHaveLength(1);
      const loop = loops[0];
      expect(loop).toHaveLength(6 * (2 * radius + 1));
      loop.forEach((point, index) => {
        const next = loop[(index + 1) % loop.length];
        // Every side is exactly one hex side long.
        expect(Math.hypot(next.x - point.x, next.y - point.y)).toBeCloseTo(
          HEX_SIZE,
          6,
        );
        // Board on one side, outside on the other.
        const mid = { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
        const len = Math.hypot(mid.x, mid.y) || 1;
        const step = HEX_HEIGHT / 4;
        const inside = pixelToHex(
          mid.x - (mid.x / len) * step,
          mid.y - (mid.y / len) * step,
        );
        const outside = pixelToHex(
          mid.x + (mid.x / len) * step,
          mid.y + (mid.y / len) * step,
        );
        expect(board.has(coordToKey(inside))).toBe(true);
        expect(board.has(coordToKey(outside))).toBe(false);
      });
    },
  );
});

describe('boardSurroundCells', () => {
  const radius = 3;
  const hexes = generateHexesInRadius(radius);

  it('fills every ring outside the board once and never a board hex', () => {
    const cells = boardSurroundCells(hexes, new Map());
    const keys = cells.map((c) => coordToKey(c));
    expect(new Set(keys).size).toBe(keys.length);
    let expected = 0;
    for (let k = 1; k <= BOARD_SURROUND_RING_COUNT; k += 1) {
      expected += 6 * (radius + k);
    }
    expect(cells).toHaveLength(expected);
    for (const cell of cells) {
      const distance = hexDistance(cell, { q: 0, r: 0 });
      expect(distance).toBeGreaterThan(radius);
      expect(cell.ring).toBe(distance - radius);
    }
  });

  it('continues the edge terrain outward, deterministically', () => {
    // Heavy woods everywhere except a paved road along r = 0.
    const terrain = lookupOf(
      boardTerrain(radius, (_q, r) =>
        r === 0
          ? [{ type: TerrainType.Pavement, level: 0 }]
          : [{ type: TerrainType.HeavyWoods, level: 1 }],
      ),
    );
    const cells = boardSurroundCells(hexes, terrain);
    expect(boardSurroundCells(hexes, terrain)).toEqual(cells);
    const ringOne = cells.filter((c) => c.ring === 1);
    const matching = ringOne.filter((c) => {
      const source = terrain.get(coordToKey(c.source));
      const sourceKey =
        source?.features[0].type === TerrainType.Pavement
          ? 'pavement'
          : 'heavy-woods';
      return (c.secondary ?? c.base) === sourceKey;
    });
    expect(matching.length / ringOne.length).toBeGreaterThanOrEqual(0.75);
    // The road leaves the board on both sides.
    const roadEnds = cells.filter(
      (c) => c.r === 0 && Math.abs(c.q) === radius + 1,
    );
    expect(roadEnds.map((c) => c.base)).toEqual(['pavement', 'pavement']);
    // Woods dominate the surround as they dominate the board.
    const woods = cells.filter((c) => c.secondary === 'heavy-woods');
    expect(woods.length / cells.length).toBeGreaterThan(0.5);
    // Some cell-by-cell variation, not a copy of one edge.
    expect(new Set(cells.map((c) => c.variant)).size).toBeGreaterThan(2);
  });

  it.each([
    TerrainType.Clear,
    TerrainType.Sand,
    TerrainType.Mud,
    TerrainType.Snow,
    TerrainType.Ice,
    TerrainType.Swamp,
    TerrainType.PlantedField,
    TerrainType.HeavyIndustrial,
    TerrainType.Road,
    TerrainType.Pavement,
    TerrainType.HeavyWoods,
    TerrainType.Building,
    TerrainType.Rubble,
    TerrainType.Water,
  ])('continues %s in the colour the board paints it', (type) => {
    const features = [{ type, level: 1 }];
    const terrain = lookupOf(boardTerrain(radius, () => features));
    const { fill } = surfaceKindFor(features);
    const painted = [
      ...boardSurroundCells(hexes, terrain),
      ...boardSurroundTile(hexes, terrain).cells,
    ];
    expect(new Set(painted.map((cell) => cell.fill))).toEqual(new Set([fill]));
  });

  it('never continues mines, fire or smoke', () => {
    // The same colour as open ground, so a mined hex cannot be told apart.
    const clear = surfaceKindFor([{ type: TerrainType.Clear, level: 0 }]).fill;
    const terrain = lookupOf(
      boardTerrain(radius, () => [
        { type: TerrainType.Mines, level: 1 },
        { type: TerrainType.Fire, level: 1 },
        { type: TerrainType.Smoke, level: 1 },
      ]),
    );
    const cells = boardSurroundCells(hexes, terrain);
    for (const cell of cells) {
      expect(cell.fill).toBe(clear);
      expect(cell.base).toBe('clear');
      expect(cell.secondary).toBeNull();
    }
    for (const cell of boardSurroundTile(hexes, terrain).cells) {
      expect(cell.fill).toBe(clear);
    }
  });
});

describe('boardSurroundTile', () => {
  it('is a lattice-aligned repeat drawn from the board mix', () => {
    const terrain = lookupOf(
      boardTerrain(3, (q) =>
        q > 0
          ? [{ type: TerrainType.Building, level: 2 }]
          : [{ type: TerrainType.LightWoods, level: 1 }],
      ),
    );
    const tile = boardSurroundTile(generateHexesInRadius(3), terrain);
    // A whole number of hex columns pairs and hex rows, so the repeat
    // lands on the real board lattice.
    expect(tile.width / (3 * HEX_SIZE)).toBeCloseTo(
      Math.round(tile.width / (3 * HEX_SIZE)),
      9,
    );
    expect(tile.height / HEX_HEIGHT).toBeCloseTo(
      Math.round(tile.height / HEX_HEIGHT),
      9,
    );
    const keys = new Set(tile.cells.map((c) => c.secondary));
    expect(keys).toEqual(new Set(['medium-building', 'light-woods']));
    for (const cell of tile.cells) {
      const hex = pixelToHex(cell.x, cell.y);
      // Every centre sits on a lattice hex centre.
      const snapped = {
        x: 1.5 * HEX_SIZE * hex.q,
        y: HEX_HEIGHT * (hex.r + hex.q / 2),
      };
      expect(cell.x).toBeCloseTo(snapped.x, 6);
      expect(cell.y).toBeCloseTo(snapped.y, 6);
      // Edge copies must use the original hex's art, even across a wrap.
      const original = pixelToHex(
        (cell.x + tile.width) % tile.width,
        (cell.y + tile.height) % tile.height,
      );
      expect(cell.q).toBeCloseTo(original.q);
      expect(cell.r).toBeCloseTo(original.r);
    }
  });
});

describe('boardSurroundCoverRect', () => {
  function contains(
    polygon: readonly { x: number; y: number }[],
    p: { x: number; y: number },
  ): boolean {
    let sign = 0;
    for (let i = 0; i < polygon.length; i += 1) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      if (cross === 0) continue;
      const s = Math.sign(cross);
      if (sign !== 0 && s !== sign) return false;
      sign = s;
    }
    return true;
  }

  const views = ['-4000 -2500 12000 5000', '20000 -9000 600 400'];
  const modes = [
    ['topDown', 0],
    ...([0, 1, 2, 3, 4, 5] as const).map((s) => ['isometric2d', s] as const),
  ] as const;

  it.each(views)(
    'covers every viewBox corner in every projection (%s)',
    (vb) => {
      const [x, y, w, h] = vb.split(' ').map(Number);
      const corners = [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
      for (const [mode, step] of modes) {
        const rect = boardSurroundCoverRect(vb);
        const projected = [
          { x: rect.x, y: rect.y },
          { x: rect.x + rect.width, y: rect.y },
          { x: rect.x + rect.width, y: rect.y + rect.height },
          { x: rect.x, y: rect.y + rect.height },
        ].map((p) =>
          projectMapPoint(p, mode, step as MapIsometricRotationStep),
        );
        for (const corner of corners) {
          expect(contains(projected, corner)).toBe(true);
        }
      }
    },
  );
});

describe('boardSurroundHexPath', () => {
  const centers: readonly (readonly [number, number])[] = [
    [0, 0],
    [720, 0],
    [-440, -495.3],
  ];

  afterEach(() => jest.restoreAllMocks());

  it('serializes identically when server and browser trig differ by the last bit', () => {
    const exact = centers.map(([x, y]) => boardSurroundHexPath(x, y));
    const cos = Math.cos;
    const sin = Math.sin;
    const nudge = (value: number): number => value * (1 + Number.EPSILON);
    jest.spyOn(Math, 'cos').mockImplementation((a) => nudge(cos(a)));
    jest.spyOn(Math, 'sin').mockImplementation((a) => nudge(sin(a)));
    const drifted = centers.map(([x, y]) => boardSurroundHexPath(x, y));
    expect(drifted).toEqual(exact);
  });

  it('writes the flat-top corners at two decimals with no exponent residue', () => {
    expect(boardSurroundHexPath(720, 0)).toBe(
      'M760,0L740,34.64L700,34.64L680,0L700,-34.64L740,-34.64Z',
    );
  });
});
