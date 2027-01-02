import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { boardSurroundCoverRect } from '../HexMapDisplay.boardSurround';
import { landBeyond } from '../HexMapDisplay.boardSurroundLand';
import {
  TABLETOP_STANDING_TERRAIN,
  tabletopLandPaths,
  tabletopLandScenery,
} from '../HexMapDisplay.boardSurroundTabletop';
import { generateHexesInRadius } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';

const RADIUS = 3;
const DEPTH = 0.76;
const hexes = generateHexesInRadius(RADIUS);

function ground(
  elevation: (hex: IHexCoordinate) => number,
  features: IHexTerrain['features'] = [],
): ReadonlyMap<string, IHexTerrain> {
  return new Map(
    hexes.map((coordinate) => [
      coordToKey(coordinate),
      { coordinate, elevation: elevation(coordinate), features },
    ]),
  );
}

const pointsOf = (d: string) =>
  d
    .slice(1, -1)
    .split('ZM')
    .map((ring) => ring.split('L').map((p) => p.split(',').map(Number)));

describe('the land on the Tabletop', () => {
  it('shows the top of every cell in sight, and no faces on level ground', () => {
    const level = ground(() => 1);
    const land = landBeyond(hexes, level);
    const shapes = tabletopLandPaths(
      land,
      createTabletopProjection(hexes, level, 0),
    ).flatMap(({ d }) => pointsOf(d));
    // All but the last of it, which is haze on haze.
    const inner = land.cells.filter(({ ring }) => ring <= 12).length;
    expect(shapes.length).toBeGreaterThan(inner);
    expect(shapes.length).toBeLessThan(land.cells.length);
    for (const shape of shapes) expect(shape).toHaveLength(6);
  });

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'paints high ground over the low ground behind it at heading %i',
    (step) => {
      const ridge = ground(({ q }) => (q > 0 ? 3 : 0));
      const projection = createTabletopProjection(hexes, ridge, step);
      const land = landBeyond(hexes, ridge);
      const paths = tabletopLandPaths(land, projection);
      // The same land a level at a time, each faces first.
      const levels = [...new Set(land.cells.map((c) => c.terrain.elevation))];
      const inOrder = levels
        .sort((a, b) => a - b)
        .flatMap((elevation) =>
          tabletopLandPaths(
            {
              ...land,
              cells: land.cells.filter(
                ({ terrain }) => terrain.elevation === elevation,
              ),
            },
            projection,
          ),
        );
      expect(levels.length).toBeGreaterThan(2);
      expect(paths).toEqual(inOrder);
      const corners = paths.map(({ d }) => pointsOf(d)[0].length);
      expect(corners).toContain(4);
      expect(corners.lastIndexOf(6)).toBe(corners.length - 1);
    },
  );

  it('takes few paths for many cells', () => {
    const level = ground(() => 0);
    const land = landBeyond(hexes, level);
    const paths = tabletopLandPaths(
      land,
      createTabletopProjection(hexes, level, 0),
    );
    expect(paths.length).toBeLessThan(land.cells.length / 10);
  });

  it('stands scenery on the near land only, far to near', () => {
    const woods = ground(() => 0, [{ type: TerrainType.LightWoods, level: 1 }]);
    const cells = tabletopLandScenery(
      landBeyond(hexes, woods),
      createTabletopProjection(hexes, woods, 0),
    );
    expect(cells.length).toBeGreaterThan(20);
    let last = -Infinity;
    for (const { q, r, ring, terrain } of cells) {
      expect(ring).toBeLessThanOrEqual(4);
      expect(
        terrain.features.some(({ type }) =>
          TABLETOP_STANDING_TERRAIN.has(type),
        ),
      ).toBe(true);
      expect(2 * r + q).toBeGreaterThanOrEqual(last);
      last = 2 * r + q;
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
