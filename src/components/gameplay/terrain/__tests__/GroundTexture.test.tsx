/** @spec docs/features/playing-a-battle.md */
import { render } from '@testing-library/react';
import React from 'react';

import {
  type IHexCoordinate,
  type IHexTerrain,
  type MapIsometricRotationStep,
  TerrainType,
} from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  generateHexesInRadius,
  hexPath,
  hexToPixel,
} from '../../HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { TabletopTile } from '../../tabletop/TabletopTile';
import { tabletopHexVertex } from '../../tabletop/TabletopTile.model';
import {
  surfaceKindFor,
  tabletopSurfaceFor,
} from '../../tabletop/TabletopTile.surface';
import { terrainInk } from '../../tabletop/terrainInk';
import { GroundTexture } from '../GroundTexture';

type Features = IHexTerrain['features'];

const HERE = { q: 2, r: -1 };
const [THERE] = hexNeighbors(HERE);
const GRASS: Features = [];
const WOODS: Features = [{ type: TerrainType.HeavyWoods, level: 1 }];
const SAND: Features = [{ type: TerrainType.Sand, level: 1 }];
const LAKE: Features = [{ type: TerrainType.Water, level: 1 }];
const FROZEN: Features = [...LAKE, { type: TerrainType.Ice, level: 1 }];

const cell = (
  coordinate: IHexCoordinate,
  features: Features,
  elevation = 0,
): IHexTerrain => ({ coordinate, features, elevation });

const lookup = (...rows: IHexTerrain[]): ReadonlyMap<string, IHexTerrain> =>
  new Map(rows.map((row) => [coordToKey(row.coordinate), row]));

/** Everything painted on one hex besides its own ground plate. */
function edgesOf(
  hex: IHexCoordinate,
  rows: ReadonlyMap<string, IHexTerrain>,
  local = false,
): Element[] {
  const { kind } = surfaceKindFor(rows.get(coordToKey(hex))!.features);
  const { container } = render(
    <svg>
      <GroundTexture hex={hex} terrainLookup={rows} kind={kind} local={local} />
    </svg>,
  );
  return Array.from(container.querySelectorAll('path')).slice(1);
}

const attributes = (paths: readonly Element[], name: string) =>
  paths.map((path) => path.getAttribute(name));

function pointsOf(path: Element) {
  const numbers = (path.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(
    Number,
  );
  return numbers.flatMap((x, i) => (i % 2 ? [] : [{ x, y: numbers[i + 1] }]));
}

describe('ground transitions', () => {
  it('trades colour and brush marks across a level border', () => {
    const rows = lookup(cell(HERE, GRASS), cell(THERE, WOODS));
    for (const [hex, own, other] of [
      [HERE, GRASS, WOODS],
      [THERE, WOODS, GRASS],
    ] as const) {
      const edges = edgesOf(hex, rows);
      const { kind, fill } = surfaceKindFor(other);
      const fills = attributes(edges, 'fill');
      expect(new Set(fills)).toEqual(new Set([fill, `url(#ground-${kind})`]));
      expect(fills).not.toContain(terrainInk[surfaceKindFor(own).kind].dark);
      // Both sides must reach an even mix where they meet, or a line remains.
      const clear = edges
        .filter((path) => path.getAttribute('fill') === fill)
        .reduce((left, p) => left * (1 - Number(p.getAttribute('opacity'))), 1);
      expect(clear).toBeCloseTo(0.5, 1);
    }
  });

  it('paints in board space, so a brush mark crosses the border unbroken', () => {
    const rows = lookup(cell(HERE, SAND), cell(THERE, WOODS));
    const { x, y } = hexToPixel(HERE);
    const flat = edgesOf(HERE, rows);
    const local = edgesOf(HERE, rows, true);
    expect(flat.length).toBeGreaterThan(0);
    expect(attributes(local, 'd')).toEqual(attributes(flat, 'd'));
    for (const path of flat) expect(path.closest('[transform]')).toBeNull();
    for (const path of local)
      expect(path.closest('[transform]')).toHaveAttribute(
        'transform',
        `translate(${-x} ${-y})`,
      );
  });

  it('matches the relief already in a raised tabletop neighbour', () => {
    const there = cell(THERE, WOODS, 3);
    const rows = lookup(cell(HERE, SAND, 3), there);
    const raised = tabletopSurfaceFor(THERE, there).fill;
    const base = surfaceKindFor(WOODS).fill;
    expect(raised).not.toBe(base);
    expect(attributes(edgesOf(HERE, rows, true), 'fill')).toContain(raised);
    // The flat map lays its relief wash over the finished ground.
    expect(attributes(edgesOf(HERE, rows), 'fill')).toContain(base);
  });

  it('keeps one shape at all six headings', () => {
    const rows = lookup(cell(HERE, SAND), cell(THERE, WOODS));
    const views = ([0, 1, 2, 3, 4, 5] as MapIsometricRotationStep[]).map(
      (step) => {
        const { container } = render(
          <svg>
            <TabletopTile
              hex={HERE}
              terrain={rows.get(coordToKey(HERE))}
              terrainLookup={rows}
              projection={createTabletopProjection(
                generateHexesInRadius(3),
                rows,
                step,
              )}
              occupied={false}
            />
          </svg>,
        );
        return Array.from(
          container.querySelectorAll('[data-ground-edge]'),
          (path) => path.outerHTML,
        ).join('');
      },
    );
    expect(views[0]).toContain('url(#ground-woods)');
    expect(new Set(views).size).toBe(1);
  });

  it('stays inside its hex and leaves the middle to its own terrain', () => {
    const ring = hexNeighbors(HERE).map((hex) => cell(hex, WOODS));
    const edges = edgesOf(HERE, lookup(cell(HERE, GRASS), ...ring));
    const { x, y } = hexToPixel(HERE);
    const corner = tabletopHexVertex(0).x;
    const apothem = tabletopHexVertex(1).y;
    for (const path of edges) {
      for (const point of pointsOf(path)) {
        const dx = Math.abs(point.x - x);
        const dy = Math.abs(point.y - y);
        const reach = Math.max(dy / apothem, dx / corner + dy / (2 * apothem));
        expect(reach).toBeLessThanOrEqual(1.0001);
        expect(reach).toBeGreaterThan(0.6);
      }
    }
    // Six borders with one material are batched instead of six sets of nodes.
    expect(edges.length).toBeLessThanOrEqual(4);
  });

  it('draws every border differently, and the same way each time', () => {
    const ring = hexNeighbors(HERE).map((hex) => cell(hex, WOODS));
    const rows = lookup(cell(HERE, GRASS), ...ring);
    const shapes = attributes(edgesOf(HERE, rows), 'd');
    expect(attributes(edgesOf(HERE, rows), 'd')).toEqual(shapes);
    const { x, y } = hexToPixel(HERE);
    const depths = (shapes[0] ?? '')
      .split('M')
      .slice(1)
      .map((d) =>
        (d.match(/-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/g) ?? [])
          .map((point) => point.split(',').map(Number))
          .map(([px, py]) => Math.hypot(px - x, py - y).toFixed(1))
          .join(),
      );
    expect(depths).toHaveLength(6);
    expect(new Set(depths).size).toBe(6);
  });

  it('never smears over a cliff', () => {
    for (const drop of [-1, 1, 3]) {
      const rows = lookup(cell(HERE, GRASS), cell(THERE, WOODS, drop));
      expect(edgesOf(HERE, rows)).toHaveLength(0);
      expect(edgesOf(THERE, rows)).toHaveLength(0);
    }
    const terrace = lookup(cell(HERE, GRASS, 2), cell(THERE, WOODS, 2));
    expect(edgesOf(HERE, terrace).length).toBeGreaterThan(0);
  });

  it.each([
    ['pavement', [{ type: TerrainType.Pavement, level: 1 }]],
    ['industry', [{ type: TerrainType.HeavyIndustrial, level: 1 }]],
    ['a building', [...SAND, { type: TerrainType.Building, level: 2 }]],
  ] as const)('keeps the edge of %s crisp on both sides', (_, block) => {
    const rows = lookup(cell(HERE, GRASS), cell(THERE, block));
    expect(edgesOf(HERE, rows)).toHaveLength(0);
    expect(edgesOf(THERE, rows)).toHaveLength(0);
  });

  it('keeps land and water in their own pigments at the shore', () => {
    for (const water of [LAKE, FROZEN]) {
      const rows = lookup(cell(HERE, GRASS), cell(THERE, water));
      const [bank, ...rest] = edgesOf(HERE, rows);
      expect(rest).toHaveLength(0);
      expect(bank).toHaveAttribute('data-ground-edge', 'bank');
      expect(bank).toHaveAttribute('fill', terrainInk.grass.dark);
      const far = attributes(edgesOf(THERE, rows), 'fill');
      expect(far).toEqual(
        water === LAKE ? [terrainInk.shallowWater.light] : [],
      );
    }
  });

  it('shows nothing along an unknown or matching neighbour', () => {
    const rows = lookup(cell(HERE, GRASS), cell(THERE, GRASS));
    expect(edgesOf(HERE, rows)).toHaveLength(0);
    const { x, y } = hexToPixel(HERE);
    const { container } = render(
      <svg>
        <GroundTexture hex={HERE} terrainLookup={rows} kind="grass" />
      </svg>,
    );
    expect(container.querySelector('path')).toHaveAttribute('d', hexPath(x, y));
  });
});
