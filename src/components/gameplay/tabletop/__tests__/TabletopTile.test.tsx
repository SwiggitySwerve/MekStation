/**
 * Tests: one tabletop tile. Walls appear only on camera-facing edges to
 * lower ground at every heading, the real board edge gets a dark-and-gold
 * rim, water gets a shore, roads connect, all art except walls ignores
 * the pointer, and the shared defs mount once.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { render } from '@testing-library/react';
import * as React from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { TabletopTile, TabletopTileDefs } from '../TabletopTile';

jest.mock('../TabletopScenery', () => ({
  TabletopScenery: ({ hex }: { hex: IHexCoordinate }) => (
    <g data-testid={`scenery-${hex.q}-${hex.r}`} />
  ),
}));

const steps: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];
const hexes = generateHexesInRadius(2);
const origin = { q: 0, r: 0 };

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

function renderTile(
  hex: IHexCoordinate,
  rows: ReadonlyMap<string, IHexTerrain>,
  step: MapIsometricRotationStep,
) {
  const projection = createTabletopProjection(hexes, rows, step);
  return render(
    <svg>
      <TabletopTile
        hex={hex}
        terrain={rows.get(coordToKey(hex))}
        terrainLookup={rows}
        projection={projection}
        occupied={false}
      />
    </svg>,
  );
}

describe('TabletopTile', () => {
  it.each(steps)(
    'picks out the upper lip of a hollow even when its wall faces away in view %d',
    (step) => {
      const lower = hexNeighbors(origin)[(6 - step) % 6];
      const raised = renderTile(
        origin,
        lookup(terrain(lower.q, lower.r, -1)),
        step,
      );
      const crest = raised.getByTestId('tabletop-step-crest');
      expect(crest.getAttribute('d')?.match(/M/g)).toHaveLength(1);
      expect(crest.closest('[pointer-events="none"]')).not.toBeNull();
      expect(raised.queryByTestId('tabletop-tile-walls')).toBeNull();
      raised.unmount();
      const flat = renderTile(origin, lookup(), step);
      expect(flat.queryByTestId('tabletop-step-crest')).toBeNull();
    },
  );

  it.each(steps)(
    'draws walls only to the lower camera-facing neighbours at heading %d',
    (step) => {
      // Origin at +2 ringed by 0; one neighbour at +3 stays wall-free.
      const higher = hexNeighbors(origin)[step];
      const rows = lookup(terrain(0, 0, 2), terrain(higher.q, higher.r, 3));
      const { getByTestId } = renderTile(origin, rows, step);
      const tile = getByTestId('tabletop-tile-0-0');
      const walls = Array.from(tile.querySelectorAll('[data-wall-edge]')).map(
        (wall) => Number(wall.getAttribute('data-wall-edge')),
      );
      const expected = [0, 1, 2, 3, 4, 5].filter((edge) => {
        if ((edge + step) % 6 > 2) return false;
        const neighbour = hexNeighbors(origin)[(edge + 2) % 6];
        return !(neighbour.q === higher.q && neighbour.r === higher.r);
      });
      expect(walls).toEqual(expected);
      expect(tile).toHaveAttribute('pointer-events', 'none');
      expect(getByTestId('tabletop-tile-walls')).toHaveAttribute(
        'pointer-events',
        'visiblePainted',
      );
      expect(getByTestId('scenery-0-0')).toBeInTheDocument();
    },
  );

  it.each(steps)(
    'casts a short directional shadow on the lower surface at heading %d',
    (step) => {
      const caster = hexNeighbors(origin)[(6 - step) % 6];
      const { getByTestId, unmount } = renderTile(
        origin,
        lookup(terrain(caster.q, caster.r, 2)),
        step,
      );
      const shade = getByTestId('tabletop-cast-shadow');
      expect(shade.getAttribute('d')).toMatch(/^M.*Z/);
      expect(shade).toHaveAttribute('pointer-events', 'none');
      unmount();
      const flat = renderTile(
        origin,
        lookup(terrain(caster.q, caster.r, 2), terrain(0, 0, 2)),
        step,
      );
      expect(flat.queryByTestId('tabletop-cast-shadow')).toBeNull();
    },
  );
  it('gives the real board edge a gold-and-dark rim with plinth walls', () => {
    const edgeHex = { q: 0, r: 2 };
    const rows = lookup(terrain(0, 2, 1), terrain(0, 0, -1));
    const { getByTestId, container } = renderTile(edgeHex, rows, 0);
    const tile = getByTestId('tabletop-tile-0-2');
    expect(tile.getAttribute('data-tabletop-rim')).not.toBe('');
    expect(getByTestId('tabletop-tile-rim')).toBeInTheDocument();
    const rimWalls = container.querySelectorAll('[data-wall-kind="rim"]');
    expect(rimWalls.length).toBeGreaterThan(0);
    // Plinth reaches one level below the lowest top plus the plinth depth.
    const projection = createTabletopProjection(hexes, rows, 0);
    const expected = projection.lift(edgeHex) - projection.lift(origin) + 9;
    for (const wall of Array.from(rimWalls)) {
      expect(Number(wall.getAttribute('data-wall-drop'))).toBeCloseTo(
        expected,
        2,
      );
    }
  });

  it('keeps the edge trim off an interior hex', () => {
    const rows = lookup(terrain(0, 2, 1));
    const { getByTestId, queryByTestId } = renderTile(origin, rows, 0);
    expect(getByTestId('tabletop-tile-0-0')).toHaveAttribute(
      'data-tabletop-rim',
      '',
    );
    expect(queryByTestId('tabletop-tile-rim')).toBeNull();
  });

  it('draws water, connected roads and a quiet urban pavement surface', () => {
    const rows = lookup(
      terrain(0, 0, 0, { type: TerrainType.Road, level: 1 }),
      terrain(1, 0, 0, { type: TerrainType.Road, level: 1 }),
      terrain(0, 1, 0, { type: TerrainType.Water, level: 1 }),
      terrain(-1, 0, 0, { type: TerrainType.Building, level: 2 }),
    );
    const road = renderTile(origin, rows, 0);
    expect(road.getByTestId('terrain-road-0-0')).toHaveAttribute(
      'data-road-directions',
      '2',
    );
    road.unmount();
    const water = renderTile({ q: 0, r: 1 }, rows, 0);
    expect(water.getByTestId('tabletop-tile-0-1')).toHaveAttribute(
      'data-tabletop-surface',
      'shallowWater',
    );
    water.unmount();
    const urban = renderTile({ q: -1, r: 0 }, rows, 0);
    expect(urban.getByTestId('tabletop-tile--1-0')).toHaveAttribute(
      'data-tabletop-surface',
      'pavement',
    );
  });

  it('mounts one shared clip and every texture variant pattern', () => {
    const { container } = render(
      <svg>
        <defs>
          <TabletopTileDefs />
        </defs>
      </svg>,
    );
    expect(container.querySelectorAll('clipPath')).toHaveLength(1);
    expect(container.querySelectorAll('pattern')).toHaveLength(20);
    expect(container.querySelector('#tabletop-tile-grain-3')).toHaveAttribute(
      'href',
      '#tabletop-tile-grain-0',
    );
  });
});
