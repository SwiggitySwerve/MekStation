/**
 * The land beyond the edge, as the 3D view and the Tabletop share it: where it
 * lies, how high it is, what goes on in it and what never does.
 */
import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { boardHexes } from '@/utils/gameplay/boardShape';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { MAX_POLAR } from '../../BattleView3D/battleView3d.model';
import { LEVEL_HEIGHT } from '../../BattleView3D/boardGeometry';
import { tabletopChannels } from '../../tabletop/tabletopColor';
import {
  distanceBeyond,
  type ILandBeyond,
  type ILandCell,
  LAND_DIM,
  LAND_REACH,
  LAND_RINGS,
  landBeyond,
  landHaze,
  landTone,
} from '../HexMapDisplay.boardSurroundLand';
import { generateHexesInRadius, hexToPixel } from '../renderHelpers';

type Features = IHexTerrain['features'];
type Lookup = ReadonlyMap<string, IHexTerrain>;

const RADIUS = 9;
const HEXAGON = generateHexesInRadius(RADIUS);

function groundOf(
  hexes: readonly IHexCoordinate[],
  features: (hex: IHexCoordinate) => Features = () => [],
  elevation: (hex: IHexCoordinate) => number = () => 0,
): Lookup {
  return new Map(
    hexes.map((coordinate) => [
      coordToKey(coordinate),
      {
        coordinate,
        elevation: elevation(coordinate),
        features: features(coordinate),
      },
    ]),
  );
}

const ring = (land: ILandBeyond, n: number): readonly ILandCell[] =>
  land.cells.filter((cell) => cell.ring === n);
const holds = (terrain: IHexTerrain | undefined, type: TerrainType): boolean =>
  terrain?.features.some((feature) => feature.type === type) ?? false;
/** The same land as new objects, past the memory of the last board. */
function freshLand(
  hexes: readonly IHexCoordinate[],
  ground: Lookup,
): ILandBeyond {
  landBeyond([{ q: 0, r: 0 }], new Map());
  return landBeyond(hexes, new Map(ground));
}

/** Uneven everywhere: terraces, a wood, a pond and a river of two hexes. */
const MIXED = groundOf(
  HEXAGON,
  ({ q, r }) =>
    r === 0 || r === 1
      ? [{ type: TerrainType.Water, level: 1 }]
      : q > 3
        ? [{ type: TerrainType.LightWoods, level: 1 }]
        : [],
  ({ q, r }) => (r === 0 || r === 1 ? 0 : 1 + (Math.abs(3 * q + r) % 4)),
);

describe('the land beyond the edge', () => {
  it.each([
    ['a hexagon', HEXAGON],
    ['a wide map', boardHexes({ radius: 6, halfWidth: 15 })],
  ])('closes around %s without a hole', (_, hexes) => {
    const ground = groundOf(hexes);
    const land = landBeyond(hexes, ground);
    const known = new Set([...hexes.map(coordToKey), ...land.terrain.keys()]);
    for (const hex of hexes)
      expect(land.terrain.has(coordToKey(hex))).toBe(false);
    for (const inner of [
      ...hexes,
      ...land.cells.filter((c) => c.ring < LAND_RINGS),
    ])
      for (const next of hexNeighbors(inner))
        expect(known.has(coordToKey(next))).toBe(true);
  });

  it('is the same each time it is made, in whatever order the hexes come', () => {
    const first = freshLand(HEXAGON, MIXED);
    const again = freshLand([...HEXAGON].reverse(), MIXED);
    expect(again).not.toBe(first);
    expect(again).toEqual(first);
  });

  it('draws on no random stream', () => {
    const random = jest.spyOn(Math, 'random');
    freshLand(HEXAGON, MIXED);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it('meets the edge at its height and never stands before it', () => {
    const land = landBeyond(HEXAGON, MIXED);
    for (const cell of ring(land, 1)) {
      const edge = hexNeighbors(cell)
        .map((hex) => MIXED.get(coordToKey(hex))?.elevation)
        .filter((level) => level !== undefined);
      expect(cell.terrain.elevation).toBe(Math.min(...edge));
    }
  });

  it('runs out gently: no wall from one hex of it to the next', () => {
    const cliff = groundOf(HEXAGON, undefined, ({ q }) => (q > 0 ? 6 : 0));
    const land = landBeyond(HEXAGON, cliff);
    const steepest = (from: number, to: number) =>
      Math.max(
        ...land.cells
          .filter((cell) => cell.ring >= from && cell.ring <= to)
          .flatMap((cell) =>
            hexNeighbors(cell).map((next) => {
              const other = land.terrain.get(coordToKey(next));
              return other
                ? Math.abs(other.elevation - cell.terrain.elevation)
                : 0;
            }),
          ),
      );
    expect(steepest(1, 1)).toBe(6);
    expect(steepest(5, LAND_RINGS)).toBeLessThanOrEqual(2);
  });

  it('lets a straight step of the edge bend and end within a few hexes', () => {
    // A step of one level that runs off the east side of the map.
    const step = groundOf(HEXAGON, undefined, ({ q, r }) =>
      2 * r + q > 0 ? 1 : 0,
    );
    const land = landBeyond(HEXAGON, step);
    const straight = land.cells.filter(({ q, r, terrain }) => {
      const southern = 2 * r + q > 0 ? 1 : 0;
      return (
        q > RADIUS && Math.abs(2 * r + q) <= 2 && terrain.elevation === southern
      );
    });
    const all = land.cells.filter(
      ({ q, r }) => q > RADIUS && Math.abs(2 * r + q) <= 2,
    );
    // Half of them would fit any ground; all of them, a step that runs on.
    expect(straight.length / all.length).toBeLessThan(0.85);
  });

  it('hides no hex of the edge, even from the flattest view in 3D', () => {
    // Terraces that climb along the edge, so that high land lies beside low.
    const steep = groundOf(HEXAGON, undefined, ({ q, r }) =>
      Math.max(0, Math.round((q + 2 * r) / 2)),
    );
    const edge = HEXAGON.filter((hex) =>
      hexNeighbors(hex).some((next) => !steep.has(coordToKey(next))),
    );
    for (const cell of landBeyond(HEXAGON, steep).cells) {
      // The first ring is as low as the board beside it.
      if (cell.ring === 1) continue;
      const from = hexToPixel(cell);
      for (const hex of edge) {
        const at = hexToPixel(hex);
        // From the side of the land to the far side of the hex, in hex radii.
        const gap =
          (Math.hypot(at.x - from.x, at.y - from.y) - HEX_HEIGHT) / HEX_SIZE;
        const above =
          cell.terrain.elevation - steep.get(coordToKey(hex))!.elevation;
        const sight =
          Math.tan(Math.PI / 2 - MAX_POLAR) * Math.max(0, gap) + 1e-6;
        expect(above * LEVEL_HEIGHT).toBeLessThanOrEqual(sight);
      }
    }
  });

  it('stays level before a level edge', () => {
    const land = landBeyond(
      HEXAGON,
      groundOf(HEXAGON, undefined, () => 2),
    );
    expect(new Set(land.cells.map((c) => c.terrain.elevation))).toEqual(
      new Set([2]),
    );
  });

  it('continues cover but no trace of the battle, no works and no marks', () => {
    const hidden = [
      TerrainType.Mines,
      TerrainType.Fire,
      TerrainType.Smoke,
      TerrainType.Bridge,
      TerrainType.Trench,
      TerrainType.Rampart,
    ];
    const ground = groundOf(HEXAGON, () => [
      { type: TerrainType.LightWoods, level: 1 },
      ...hidden.map((type) => ({ type, level: 1 })),
    ]);
    const land = landBeyond(HEXAGON, ground);
    const types = new Set(
      land.cells.flatMap((c) => c.terrain.features.map(({ type }) => type)),
    );
    expect(types).toContain(TerrainType.LightWoods);
    for (const type of hidden) expect(types).not.toContain(type);
    for (const { terrain } of land.cells)
      expect(Object.keys(terrain).sort()).toEqual([
        'coordinate',
        'elevation',
        'features',
      ]);
  });

  it('is the same land when smoke, mines or fire come and go', () => {
    const land = freshLand(HEXAGON, MIXED);
    const burning = new Map(MIXED);
    for (const [key, terrain] of MIXED)
      burning.set(key, {
        ...terrain,
        features: [
          ...terrain.features,
          { type: TerrainType.Smoke, level: 2 },
          { type: TerrainType.Mines, level: 1 },
        ],
      });
    expect(landBeyond([...HEXAGON], burning)).toBe(land);
    const felled = new Map(MIXED);
    felled.set('9,-9', { ...felled.get('9,-9')!, features: [] });
    expect(landBeyond(HEXAGON, felled)).not.toBe(land);
  });

  it('carries a river on as wide as it leaves, at a corner too', () => {
    // Two hexes wide, through the corners in the west and the east.
    const river = groundOf(HEXAGON, ({ q, r }) =>
      2 * r + q === 0 || 2 * r + q === 1 || (r === 0 && Math.abs(q) === RADIUS)
        ? [{ type: TerrainType.Water, level: 1 }]
        : [],
    );
    const land = landBeyond(HEXAGON, river);
    for (const n of [1, 4, 8, 12, LAND_RINGS - 2]) {
      const wet = ring(land, n).filter((c) =>
        holds(c.terrain, TerrainType.Water),
      );
      expect(wet.length).toBeGreaterThanOrEqual(2);
      // Both mouths together; the sea that it once became had over twenty.
      expect(wet.length).toBeLessThanOrEqual(12);
    }
  });

  it('ends a pond outside as it ends inside', () => {
    const pond = groundOf(HEXAGON, ({ q, r }) =>
      q > RADIUS - 3 && Math.abs(2 * r + q) <= 3
        ? [{ type: TerrainType.Ice, level: 1 }]
        : [],
    );
    const land = landBeyond(HEXAGON, pond);
    const wet = (n: number) =>
      ring(land, n).filter(({ terrain }) => holds(terrain, TerrainType.Ice));
    expect(wet(1).length).toBeGreaterThan(1);
    for (let n = 7; n <= LAND_RINGS; n++) expect(wet(n)).toEqual([]);
  });

  it('carries the sea on along the whole coast', () => {
    const sea = groundOf(HEXAGON, ({ q }) =>
      q > 6 ? [{ type: TerrainType.Water, level: 2 }] : [],
    );
    const land = landBeyond(HEXAGON, sea);
    const east = land.cells.filter(
      ({ q, r }) => q > RADIUS + 1 && Math.abs(2 * r + q) < RADIUS,
    );
    expect(east.length).toBeGreaterThan(50);
    for (const { terrain } of east)
      expect(holds(terrain, TerrainType.Water)).toBe(true);
    const west = land.cells.filter(({ q }) => q < 0);
    for (const { terrain } of west)
      expect(holds(terrain, TerrainType.Water)).toBe(false);
  });

  it('carries a road straight on and ends one that only passes the edge', () => {
    const road = groundOf(HEXAGON, ({ q, r }) =>
      q === 0 && r <= 0 ? [{ type: TerrainType.Road, level: 1 }] : [],
    );
    const paved = landBeyond(HEXAGON, road)
      .cells.filter(({ terrain }) => holds(terrain, TerrainType.Road))
      .map(({ q, r }) => [q, r]);
    expect(paved).toEqual(
      Array.from({ length: LAND_RINGS }, (_, i) => [0, -RADIUS - 1 - i]),
    );
  });

  it('keeps the first ring open and the houses low', () => {
    const town = groundOf(HEXAGON, () => [
      { type: TerrainType.Building, level: 6 },
    ]);
    const land = landBeyond(HEXAGON, town);
    const houses = land.cells.filter(({ terrain }) =>
      holds(terrain, TerrainType.Building),
    );
    expect(houses.length).toBeGreaterThan(0);
    for (const { ring: n, terrain } of houses) {
      expect(n).toBeGreaterThan(1);
      expect(terrain.features[0].level).toBeLessThanOrEqual(2);
    }
  });
});

describe('how the land fades', () => {
  const sum = (colour: string) =>
    tabletopChannels(colour).reduce((a, b) => a + b, 0);

  it.each([
    ['a hexagon', HEXAGON],
    ['a wide map', boardHexes({ radius: 6, halfWidth: 15 })],
  ])('measures from the line of %s and is gone before it ends', (_, hexes) => {
    const land = landBeyond(hexes, groundOf(hexes));
    const at = (hex: IHexCoordinate) =>
      distanceBeyond(land.supports, hexToPixel(hex));
    for (const hex of hexes) expect(at(hex)).toBe(0);
    for (const cell of ring(land, 1)) {
      expect(at(cell)).toBeLessThan(HEX_HEIGHT / HEX_SIZE + 0.01);
    }
    // No second edge: the last ring is all haze, out to its near corner.
    for (const cell of ring(land, LAND_RINGS))
      expect(at(cell) - 1).toBeGreaterThanOrEqual(LAND_REACH);
  });

  it('grows with the distance', () => {
    expect([0, 1, 5, LAND_REACH].map(landHaze)).toEqual(
      [0, 1, 5, LAND_REACH].map(landHaze).sort((a, b) => a - b),
    );
    expect(landHaze(0)).toBe(0);
    expect(landHaze(LAND_REACH)).toBe(1);
  });

  it.each(['#f2f4f5', '#c9b27c', '#4c5a3c', '#3c6178'])(
    'dims %s at once at the line',
    (colour) => {
      expect(LAND_DIM).toBeLessThan(0.8);
      expect(sum(landTone(colour, '#808080', 0))).toBeLessThan(
        0.8 * sum(colour),
      );
    },
  );

  it('fades into the tone of the climate', () => {
    const hazeOf = (type: TerrainType | null) =>
      tabletopChannels(
        landBeyond(
          HEXAGON,
          // A forest on it must not turn snow into green haze.
          groundOf(HEXAGON, ({ q }) => [
            ...(type ? [{ type, level: 1 }] : []),
            ...(q > 2 ? [{ type: TerrainType.HeavyWoods, level: 2 }] : []),
          ]),
        ).haze,
      );
    const [sr, , sb] = hazeOf(TerrainType.Snow);
    expect(sb).toBeGreaterThanOrEqual(sr);
    const [dr, dg, db] = hazeOf(TerrainType.Sand);
    expect(dr).toBeGreaterThan(dg);
    expect(dg).toBeGreaterThan(db);
    const [gr, gg, gb] = hazeOf(null);
    expect(gg).toBeGreaterThan(gr);
    expect(gg).toBeGreaterThan(gb);
  });
});
