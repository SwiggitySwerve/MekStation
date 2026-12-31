import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';
import { TERRAIN_ART_BASE_FILLS } from '@/utils/terrain/terrainVisualMap';

import { tabletopChannels } from '../tabletopColor';
import {
  buildTabletopWalls,
  isTabletopEdgeVisible,
  tabletopBoardFloorLift,
  tabletopDirectionForEdge,
  tabletopRimEdges,
  tabletopHexVertex,
  tabletopWallDetailPath,
  type TabletopProjectPoint,
} from '../TabletopTile.model';
import { surfaceKindFor, tabletopSurfaceFor } from '../TabletopTile.surface';

const DEPTH = 0.76;
const steps = [0, 1, 2, 3, 4, 5] as const;
const origin: IHexCoordinate = { q: 0, r: 0 };

/** Same affine the board applies: scale(1 .76) rotate(step*60). */
function projector(step: number): TabletopProjectPoint {
  const t = (step * Math.PI) / 3;
  return (x, y) => ({
    x: x * Math.cos(t) - y * Math.sin(t),
    y: DEPTH * (x * Math.sin(t) + y * Math.cos(t)),
  });
}

function terrain(
  q: number,
  r: number,
  elevation: number,
  ...features: IHexTerrain['features']
): IHexTerrain {
  return { coordinate: { q, r }, elevation, features };
}

function lookup(...rows: IHexTerrain[]): ReadonlyMap<string, IHexTerrain> {
  return new Map(rows.map((row) => [coordToKey(row.coordinate), row]));
}

describe('tabletop tile edges', () => {
  it('maps every axial neighbour onto the hex edge that faces it', () => {
    steps.forEach((edge) => {
      const direction = tabletopDirectionForEdge(edge);
      const a = tabletopHexVertex(edge);
      const b = tabletopHexVertex(edge + 1);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const n = hexNeighbors(origin)[direction];
      const centre = { x: 1.5 * HEX_SIZE * n.q, y: 0 };
      centre.y = HEX_SIZE * ((Math.sqrt(3) / 2) * n.q + Math.sqrt(3) * n.r);
      // The edge midpoint is halfway to the neighbour's centre.
      expect(mid.x).toBeCloseTo(centre.x / 2, 8);
      expect(mid.y).toBeCloseTo(centre.y / 2, 8);
    });
  });

  it.each(steps)(
    'shows exactly the three edges whose projected normal faces the viewer at heading %d',
    (step) => {
      const project = projector(step);
      const visible = [0, 1, 2, 3, 4, 5].filter((edge) =>
        isTabletopEdgeVisible(edge, step),
      );
      expect(visible).toHaveLength(3);
      for (const edge of [0, 1, 2, 3, 4, 5]) {
        const a = project(tabletopHexVertex(edge).x, tabletopHexVertex(edge).y);
        const b = project(
          tabletopHexVertex(edge + 1).x,
          tabletopHexVertex(edge + 1).y,
        );
        // Screen-down normal: the edge midpoint lies below the centre.
        expect(isTabletopEdgeVisible(edge, step)).toBe((a.y + b.y) / 2 > 0);
      }
    },
  );
});

describe('tabletop tile walls', () => {
  const levelHeight = 7.33;
  const elevations = new Map<string, number>([
    ['0,0', 2],
    ['0,1', 0],
    ['1,0', -1],
    ['-1,1', 3],
    ['0,-1', -2],
  ]);
  const liftOf = (hex: IHexCoordinate): number =>
    (elevations.get(coordToKey(hex)) ?? 0) * levelHeight;

  it.each(steps)(
    'drops a wall only to lower neighbours on visible faces at heading %d',
    (step) => {
      const walls = buildTabletopWalls({
        hex: origin,
        rotationStep: step,
        project: projector(step),
        liftOf,
        rimDrop: 30,
      });
      for (const wall of walls) {
        expect(isTabletopEdgeVisible(wall.edge, step)).toBe(true);
        const neighbour = hexNeighbors(origin)[wall.direction];
        expect(wall.kind).toBe('step');
        expect(wall.drop).toBeCloseTo(liftOf(origin) - liftOf(neighbour), 8);
        expect(wall.drop).toBeGreaterThan(0);
        // Wall hangs straight down on screen from its own top edge.
        const [a, b, c, d] = wall.points;
        expect(d.x).toBeCloseTo(a.x, 8);
        expect(c.x).toBeCloseTo(b.x, 8);
        expect(d.y - a.y).toBeCloseTo(wall.drop, 8);
        expect(c.y - b.y).toBeCloseTo(wall.drop, 8);
      }
      const expectedEdges = [0, 1, 2, 3, 4, 5].filter((edge) => {
        if (!isTabletopEdgeVisible(edge, step)) return false;
        const neighbour = hexNeighbors(origin)[(edge + 2) % 6];
        return liftOf(neighbour) < liftOf(origin);
      });
      expect(walls.map((wall) => wall.edge).sort()).toEqual(expectedEdges);
    },
  );

  it('never draws a wall to an equal or higher neighbour', () => {
    const walls = buildTabletopWalls({
      hex: { q: -1, r: 1 },
      rotationStep: 0,
      project: projector(0),
      liftOf: () => 0,
      rimDrop: 30,
    });
    expect(walls).toEqual([]);
  });

  it('turns visible off-board faces into rim plinth walls of the given depth', () => {
    const contains = (hex: IHexCoordinate): boolean => hex.r <= 0;
    const walls = buildTabletopWalls({
      hex: origin,
      rotationStep: 0,
      project: projector(0),
      liftOf: () => 0,
      contains,
      rimDrop: 12,
    });
    // South-east (q+1,r0) stays on board and level; south and south-west fall off.
    expect(walls.map((wall) => [wall.edge, wall.kind])).toEqual([
      [1, 'rim'],
      [2, 'rim'],
    ]);
    expect(walls.every((wall) => wall.drop === 12)).toBe(true);
    expect(tabletopRimEdges(origin, contains)).toEqual([1, 2]);
    expect(tabletopRimEdges(origin)).toEqual([]);
  });

  it('measures the plinth floor from the lowest on-board lift and level zero', () => {
    const rows = lookup(terrain(0, 0, -2), terrain(9, 0, -5), terrain(1, 0, 3));
    const lift = (hex: IHexCoordinate): number =>
      (rows.get(coordToKey(hex))?.elevation ?? 0) * 5;
    expect(tabletopBoardFloorLift(rows, lift, (hex) => hex.q < 5)).toBe(-10);
    const raised = lookup(terrain(0, 0, 2));
    const raisedLift = (hex: IHexCoordinate): number =>
      (raised.get(coordToKey(hex))?.elevation ?? 0) * 5;
    expect(tabletopBoardFloorLift(raised, raisedLift)).toBe(0);
  });

  it('draws one joint per level and a seeded running-bond vertical joint', () => {
    const [wall] = buildTabletopWalls({
      hex: origin,
      rotationStep: 0,
      project: projector(0),
      liftOf: (hex) => (hex.q === 0 && hex.r === 0 ? 3 * levelHeight : 0),
      rimDrop: 30,
    });
    const path = tabletopWallDetailPath(wall, levelHeight, origin);
    // Two internal level joints (between 3 levels) plus three vertical joints.
    expect(path.match(/M/g)).toHaveLength(5);
    expect(path).toBe(tabletopWallDetailPath(wall, levelHeight, origin));
  });
});

describe('tabletop tile surface', () => {
  it('keeps a muted reused ground fill and stays deterministic', () => {
    const surface = tabletopSurfaceFor({ q: 3, r: -2 }, terrain(3, -2, 0));
    expect(surface.kind).toBe('grass');
    expect(surface).toEqual(
      tabletopSurfaceFor({ q: 3, r: -2 }, terrain(3, -2, 0)),
    );
    expect(surface.fill).toMatch(/^#[0-9a-f]{6}$/);
  });

  /** @spec docs/features/playing-a-battle.md */
  it('keeps cold ground blue-white and dry sand warm, even on a grassland map', () => {
    const colour = (type: TerrainType) =>
      tabletopChannels(
        tabletopSurfaceFor(origin, terrain(0, 0, 0, { type, level: 1 })).fill,
      );
    const [snowRed, snowGreen, snowBlue] = colour(TerrainType.Snow);
    expect(snowBlue).toBeGreaterThan(snowGreen);
    expect(snowRed).toBeGreaterThan(190);
    const [sandRed, sandGreen, sandBlue] = colour(TerrainType.Sand);
    expect(sandRed).toBeGreaterThan(sandGreen);
    expect(sandGreen).toBeGreaterThan(sandBlue);
    expect(colour(TerrainType.Ice)[2]).toBeGreaterThan(
      colour(TerrainType.Ice)[0],
    );
  });

  it('keeps consecutive urban terraces distinct across the seeded tile variation', () => {
    const samples = (level: number) =>
      Array.from({ length: 18 }, (_, q) => {
        const { fill } = tabletopSurfaceFor(
          { q, r: 0 },
          terrain(q, 0, level, { type: TerrainType.Building, level: 1 }),
        );
        const [r, g, b] = tabletopChannels(fill);
        return (r + g + b) / 3;
      });
    const lower = samples(1);
    const higher = samples(2);
    // A level change must carry more contrast than same-height texture noise.
    expect(Math.min(...higher) - Math.max(...lower)).toBeGreaterThan(
      Math.max(...lower) - Math.min(...lower),
    );
  });
  it('lightens raised ground and cools sunken ground', () => {
    const lum = (hex: string) =>
      tabletopChannels(hex).reduce((a, b) => a + b, 0);
    const high = tabletopSurfaceFor(origin, terrain(0, 0, 3)).fill;
    const flat = tabletopSurfaceFor(origin, terrain(0, 0, 0)).fill;
    const low = tabletopSurfaceFor(origin, terrain(0, 0, -2)).fill;
    expect(lum(high)).toBeGreaterThan(lum(flat));
    expect(lum(low)).toBeLessThan(lum(flat));
  });

  it('draws frozen water as ice', () => {
    expect(
      surfaceKindFor([
        { type: TerrainType.Water, level: 2 },
        { type: TerrainType.Ice, level: 1 },
      ]).kind,
    ).toBe('ice');
  });

  it('classifies water, woods floors, urban pavement, roads and bridges', () => {
    expect(
      tabletopSurfaceFor(
        origin,
        terrain(0, 0, 0, { type: TerrainType.Water, level: 1 }),
      ),
    ).toMatchObject({ kind: 'shallowWater', water: true });
    expect(
      tabletopSurfaceFor(
        origin,
        terrain(0, 0, 0, { type: TerrainType.Water, level: 3 }),
      ),
    ).toMatchObject({ kind: 'deepWater', water: true });
    expect(
      tabletopSurfaceFor(
        origin,
        terrain(0, 0, 0, { type: TerrainType.HeavyWoods, level: 1 }),
      ).kind,
    ).toBe('woods');
    const urban = tabletopSurfaceFor(
      origin,
      terrain(0, 0, 0, { type: TerrainType.Building, level: 2 }),
    );
    expect(urban.kind).toBe('pavement');
    expect(urban.fill).not.toBe(TERRAIN_ART_BASE_FILLS.pavement);
    expect(
      tabletopSurfaceFor(
        origin,
        terrain(0, 0, 0, { type: TerrainType.Road, level: 1 }),
      ),
    ).toMatchObject({ road: true, bridge: false });
    expect(
      tabletopSurfaceFor(
        origin,
        terrain(
          0,
          0,
          0,
          { type: TerrainType.Water, level: 1 },
          { type: TerrainType.Bridge, level: 1 },
        ),
      ),
    ).toMatchObject({ road: true, bridge: true, water: true });
    expect(
      tabletopSurfaceFor(
        origin,
        terrain(0, 0, 0, { type: TerrainType.Sand, level: 1 }),
      ).kind,
    ).toBe('sand');
    expect(tabletopSurfaceFor(origin, undefined).kind).toBe('grass');
  });
});
