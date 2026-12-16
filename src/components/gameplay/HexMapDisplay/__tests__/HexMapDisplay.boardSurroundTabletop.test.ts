/**
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import {
  coordToKey,
  hexDistance,
  hexNeighbors,
} from '@/utils/gameplay/hexMath';

import { boardSurroundCoverRect } from '../HexMapDisplay.boardSurround';
import {
  type ITabletopSurroundProjection,
  TABLETOP_STANDING_TERRAIN,
  tabletopApronCells,
  tabletopBoardPits,
  tabletopFarTile,
} from '../HexMapDisplay.boardSurroundTabletop';
import { generateHexesInRadius, hexToPixel } from '../renderHelpers';

const RADIUS = 3;
const LEVEL = 7.33;
const DEPTH = 0.76;

function lookupOf(
  terrain: readonly IHexTerrain[],
): ReadonlyMap<string, IHexTerrain> {
  return new Map(terrain.map((t) => [coordToKey(t.coordinate), t]));
}

function board(
  featuresFor: (q: number, r: number) => IHexTerrain['features'],
  elevationFor: (q: number, r: number) => number = () => 0,
): IHexTerrain[] {
  return generateHexesInRadius(RADIUS).map(({ q, r }) => ({
    coordinate: { q, r },
    elevation: elevationFor(q, r),
    features: featuresFor(q, r),
  }));
}

/** Rotation-0 stand-in for the tabletop projection owner. */
function fakeProjection(
  lookup: ReadonlyMap<string, IHexTerrain>,
): ITabletopSurroundProjection {
  const lift = (hex: IHexCoordinate): number =>
    (lookup.get(coordToKey(hex))?.elevation ?? 0) * LEVEL;
  return {
    rotationStep: 0,
    levelHeight: LEVEL,
    lift,
    offset: (hex) => ({ x: 0, y: -lift(hex) / DEPTH }),
  };
}

const hexes = generateHexesInRadius(RADIUS);
const urban = lookupOf(
  board((q, r) =>
    r === 0
      ? [{ type: TerrainType.Pavement, level: 0 }]
      : [{ type: TerrainType.Building, level: 3 }],
  ),
);

describe('tabletopApronCells', () => {
  it('keeps standing scenery off ring 1 beside a flat playable edge', () => {
    const cells = tabletopApronCells(hexes, urban, fakeProjection(urban));
    const ringOne = cells.filter((c) => c.ring === 1);
    expect(ringOne.length).toBeGreaterThan(0);
    for (const cell of ringOne) expect(cell.scenery).toBeNull();
    expect(cells.some((c) => c.scenery !== null)).toBe(true);
  });

  it('caps ring 1 decoration at the height of a raised edge', () => {
    const raised = lookupOf(
      board(
        () => [{ type: TerrainType.Building, level: 4 }],
        () => 1,
      ),
    );
    const ringOne = tabletopApronCells(
      hexes,
      raised,
      fakeProjection(raised),
    ).filter((c) => c.ring === 1);
    const decorated = ringOne.filter((c) => c.scenery);
    expect(decorated.length).toBeGreaterThan(0);
    for (const cell of decorated) {
      for (const feature of cell.scenery?.features ?? []) {
        expect(feature.level).toBeLessThanOrEqual(1);
      }
    }
  });

  it('scatters low, varied buildings instead of repeating roofs', () => {
    const cells = tabletopApronCells(hexes, urban, fakeProjection(urban));
    const buildings = cells.filter((c) =>
      c.scenery?.features.some((f) => f.type === TerrainType.Building),
    );
    const buildingSourced = cells.filter(
      (c) => c.ring > 1 && c.continues?.endsWith('building'),
    );
    expect(buildings.length).toBeGreaterThan(0);
    expect(buildings.length / buildingSourced.length).toBeLessThan(0.6);
    const keys = new Set(buildings.map(coordToKey));
    for (const cell of buildings) {
      for (const n of hexNeighbors(cell)) {
        expect(keys.has(coordToKey(n))).toBe(false);
      }
      for (const f of cell.scenery?.features ?? []) {
        expect(f.level).toBeGreaterThanOrEqual(1);
        expect(f.level).toBeLessThanOrEqual(2);
      }
    }
    expect(
      new Set(buildings.map((c) => c.scenery?.features[0].level)).size,
    ).toBe(2);
  });

  it('never continues hazards, units or playable hexes', () => {
    const hazards = lookupOf(
      board(() => [
        { type: TerrainType.Mines, level: 1 },
        { type: TerrainType.Fire, level: 1 },
        { type: TerrainType.Smoke, level: 1 },
        { type: TerrainType.HeavyWoods, level: 1 },
      ]),
    );
    const cells = tabletopApronCells(hexes, hazards, fakeProjection(hazards));
    const boardKeys = new Set(hexes.map(coordToKey));
    for (const cell of cells) {
      expect(boardKeys.has(coordToKey(cell))).toBe(false);
      expect(hexDistance(cell, { q: 0, r: 0 })).toBeGreaterThan(RADIUS);
      for (const f of cell.scenery?.features ?? []) {
        expect(TABLETOP_STANDING_TERRAIN.has(f.type)).toBe(true);
      }
    }
  });

  it('sinks ring 1 with a lowered edge and paints far to near', () => {
    const lowered = lookupOf(
      board(
        () => [],
        (q) => (q === RADIUS ? -2 : 0),
      ),
    );
    const projection = fakeProjection(lowered);
    const cells = tabletopApronCells(hexes, lowered, projection);
    const east = cells.filter((c) => c.ring === 1 && c.q === RADIUS + 1);
    expect(east.length).toBeGreaterThan(0);
    for (const cell of east) {
      expect(cell.groundLift).toBeCloseTo(-2 * LEVEL, 6);
      expect(cell.offset.y).toBeCloseTo((2 * LEVEL) / DEPTH, 6);
      expect(cell.scenery).toBeNull();
    }
    for (const cell of cells.filter((c) => c.ring > 1)) {
      expect(cell.groundLift).toBe(0);
    }
    const depths = cells.map((c) => c.y);
    for (let i = 1; i < depths.length; i += 1) {
      expect(depths[i]).toBeGreaterThanOrEqual(depths[i - 1]);
    }
  });
});

/** A land rim round a lake, so water dominates the mix but not the edge. */
const lake = lookupOf(
  board((q, r) =>
    hexDistance({ q, r }, { q: 0, r: 0 }) < RADIUS
      ? [{ type: TerrainType.Water, level: 3 }]
      : [],
  ),
);
const WATER_KEYS = new Set(['shallow-water', 'deep-water']);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('tabletopApronCells off-board ground', () => {
  it('never drops a stray water hole into land-continued ground', () => {
    const cells = tabletopApronCells(hexes, lake, fakeProjection(lake));
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(WATER_KEYS.has(cell.continues ?? '')).toBe(false);
    }
    const byRing = new Map<number, number[]>();
    for (const cell of cells) {
      byRing.set(cell.ring, [
        ...(byRing.get(cell.ring) ?? []),
        luminance(cell.fill),
      ]);
    }
    for (const tones of byRing.values()) {
      expect(Math.max(...tones) - Math.min(...tones)).toBeLessThan(12);
    }
  });
});

describe('tabletopBoardPits', () => {
  it('fills the column under every lifted or lowered hex', () => {
    const flat = lookupOf(board(() => []));
    expect(tabletopBoardPits(hexes, fakeProjection(flat))).toEqual({
      raised: '',
      lowered: '',
    });
    const dipped = lookupOf(
      board(
        () => [],
        (q, r) => (q === 0 && r === 0 ? -2 : q === 1 && r === 0 ? 1 : 0),
      ),
    );
    const pits = tabletopBoardPits(hexes, fakeProjection(dipped));
    expect(pits.lowered.match(/M/g)).toHaveLength(1);
    expect(pits.raised.match(/M/g)).toHaveLength(1);
    // The hole spans the original footprint and the sunken top.
    const ys = (pits.lowered.match(/-?\d+(\.\d+)?/g) ?? [])
      .map(Number)
      .filter((_, i) => i % 2 === 1);
    const centre = hexToPixel({ q: 0, r: 0 });
    expect(Math.min(...ys)).toBeCloseTo(
      centre.y - (HEX_SIZE * Math.sqrt(3)) / 2,
      1,
    );
    expect(Math.max(...ys)).toBeCloseTo(
      centre.y + (HEX_SIZE * Math.sqrt(3)) / 2 + (2 * LEVEL) / DEPTH,
      1,
    );
  });
});

describe('tabletopFarTile', () => {
  it('is ground only, muted, with a seamless backdrop', () => {
    const tile = tabletopFarTile(hexes, urban);
    expect(tile.cells.length).toBeGreaterThan(8);
    for (const cell of tile.cells) {
      expect(cell.base).toBeNull();
      expect(cell.secondary).toBeNull();
    }
    expect(tile.backdrop).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(tile.cells.map((c) => c.fill)).size).toBeLessThanOrEqual(8);
  });

  it('keeps every far cell near the backdrop tone, even beside a lake', () => {
    const tile = tabletopFarTile(hexes, lake);
    const backdrop = luminance(tile.backdrop);
    for (const cell of tile.cells) {
      expect(Math.abs(luminance(cell.fill) - backdrop)).toBeLessThan(8);
    }
  });
});

describe('boardSurroundCoverRect under the tabletop camera', () => {
  it.each([0, 1, 2, 3, 4, 5])('covers the viewBox at heading %i', (step) => {
    const vb = '-4000 -2500 12000 5000';
    const [x, y, w, h] = vb.split(' ').map(Number);
    const rect = boardSurroundCoverRect(vb);
    const theta = (step * Math.PI) / 3;
    const project = (p: { x: number; y: number }) => ({
      x: p.x * Math.cos(theta) - p.y * Math.sin(theta),
      y: DEPTH * (p.x * Math.sin(theta) + p.y * Math.cos(theta)),
    });
    const quad = [
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.width, y: rect.y },
      { x: rect.x + rect.width, y: rect.y + rect.height },
      { x: rect.x, y: rect.y + rect.height },
    ].map(project);
    const inside = (p: { x: number; y: number }) =>
      quad.every((a, i) => {
        const b = quad[(i + 1) % 4];
        return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= 0;
      }) ||
      quad.every((a, i) => {
        const b = quad[(i + 1) % 4];
        return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) <= 0;
      });
    for (const corner of [
      { x, y },
      { x: x + w, y },
      { x, y: y + h },
      { x: x + w, y: y + h },
    ]) {
      expect(inside(corner)).toBe(true);
    }
  });
});
