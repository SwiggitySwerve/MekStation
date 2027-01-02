/**
 * Tests: one tabletop tile. Walls appear only on camera-facing edges to
 * lower ground at every heading, the real board edge gets the line
 * where play ends, water gets a shore, roads connect, all art except walls ignores
 * the pointer, and the shared defs mount once.
 * @spec docs/features/playing-a-battle.md
 */

import { render } from '@testing-library/react';
import * as React from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { EDGE_LINE } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.boardSurroundLand';
import {
  generateHexesInRadius,
  hexPath,
  hexToPixel,
} from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { TerrainArtLayer } from '@/components/gameplay/terrain/TerrainArtLayer';
import { TerrainSymbolDefs } from '@/components/gameplay/terrain/TerrainSymbolDefs';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { TabletopTile, TabletopTileDefs } from '../TabletopTile';

jest.mock('../TabletopScenery', () => ({
  TabletopScenery: ({ hex }: { hex: IHexCoordinate }) => (
    <g data-testid={`scenery-${hex.q}-${hex.r}`} />
  ),
}));

const steps = [0, 1, 2, 3, 4, 5] as const;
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
    'draws the only wall of a hex with one lower neighbour at heading %d',
    (step) => {
      const edge = (6 - step) % 6;
      const lower = hexNeighbors(origin)[(edge + 2) % 6];
      const { getByTestId } = renderTile(
        origin,
        lookup(terrain(lower.q, lower.r, -1)),
        step,
      );
      const walls = getByTestId('tabletop-tile-walls');
      expect(walls.children).toHaveLength(1);
      expect(walls.children[0]).toHaveAttribute('data-wall-edge', `${edge}`);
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
  it('draws the line where play ends on the real board edge, and no cliff there', () => {
    const edgeHex = { q: 0, r: 2 };
    const rows = lookup(terrain(0, 2, 1), terrain(0, 0, -1));
    const { getByTestId } = renderTile(edgeHex, rows, 0);
    const tile = getByTestId('tabletop-tile-0-2');
    expect(tile.getAttribute('data-tabletop-rim')).toBe('0,1,2');
    const lines = Array.from(getByTestId('tabletop-tile-rim').children);
    expect(lines.map((line) => line.getAttribute('stroke'))).toEqual(
      EDGE_LINE.map(({ colour }) => colour),
    );
    // Of one width on the screen at every zoom, light within its dark border.
    for (const line of lines)
      expect(line).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    const [border, core] = lines.map((l) =>
      Number(l.getAttribute('stroke-width')),
    );
    expect(core).toBeLessThan(border);
    // The land goes on at the height of the edge: no face toward south.
    expect(tile.getAttribute('data-tabletop-walls')).not.toMatch(/1/);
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

  it('shares each seamless material across both views, with no per-tile pattern transforms', () => {
    const { container } = render(
      <svg>
        <defs>
          <TabletopTileDefs />
          <TerrainSymbolDefs />
        </defs>
      </svg>,
    );
    expect(container.querySelectorAll('#tabletop-tile-clip')).toHaveLength(1);
    for (const kind of [
      'grass',
      'woods',
      'rough',
      'rubble',
      'pavement',
      'shallowWater',
      'deepWater',
      'sand',
      'mud',
      'snow',
      'ice',
      'swamp',
      'field',
      'industrial',
    ]) {
      const [pattern] = container.querySelectorAll(`pattern#ground-${kind}`);
      expect(pattern).toHaveAttribute('patternUnits', 'userSpaceOnUse');
      expect(pattern.querySelectorAll('path').length).toBeGreaterThan(1);
      expect(container.querySelectorAll(`#ground-${kind}`)).toHaveLength(1);
    }
  });

  it.each(steps)(
    'locks the same material to board coordinates at heading %d',
    (step) => {
      const hex = hexNeighbors(origin)[step];
      const { x, y } = hexToPixel(hex);
      const tile = terrain(hex.q, hex.r, 2, {
        type: TerrainType.PlantedField,
        level: 1,
      });
      const rows = lookup(tile);
      const { container } = render(
        <svg>
          <TabletopTile
            hex={hex}
            terrain={tile}
            terrainLookup={rows}
            projection={createTabletopProjection(hexes, rows, step)}
            occupied={false}
          />
          <TerrainArtLayer hex={hex} terrain={tile} terrainLookup={rows} />
        </svg>,
      );
      const paths = container.querySelectorAll(
        'path[fill="url(#ground-field)"]',
      );
      expect(paths).toHaveLength(2);
      for (const path of Array.from(paths)) {
        expect(path).toHaveAttribute('d', hexPath(x, y));
        expect(path.closest('[pointer-events="none"]')).not.toBeNull();
      }
      expect(paths[0].closest('[transform]')).toHaveAttribute(
        'transform',
        `translate(${-x} ${-y})`,
      );
      expect(paths[1].closest('[transform]')).toBeNull();
      expect(container.querySelector('pattern')).toBeNull();
    },
  );

  it('follows dry banks without outlining a water-depth change', () => {
    const water = (hex: IHexCoordinate, level: number) =>
      terrain(hex.q, hex.r, 0, { type: TerrainType.Water, level });
    const ring = hexNeighbors(origin).map((hex, i) => water(hex, 1 + (i % 2)));
    const pond = water(origin, 2);
    const deep = renderTile(origin, lookup(pond, ...ring), 0);
    expect(
      deep.container.querySelector('[data-ground-edge="shore"]'),
    ).toBeNull();
    deep.unmount();
    const dry = terrain(ring[2].coordinate.q, ring[2].coordinate.r, 0);
    const bank = renderTile(origin, lookup(pond, ...ring, dry), 0);
    const shore = bank.container.querySelector('[data-ground-edge="shore"]');
    expect(shore?.getAttribute('d')?.match(/M/g)).toHaveLength(1);
    const curve = shore?.getAttribute('d');
    bank.unmount();
    const turned = renderTile(origin, lookup(pond, ...ring, dry), 4);
    expect(
      turned.container.querySelector('[data-ground-edge="shore"]'),
    ).toHaveAttribute('d', curve);
  });

  it('adds a soft fringe against woods, leaving homogeneous grass seamless', () => {
    const plain = terrain(0, 0, 0);
    const rows = lookup(
      plain,
      terrain(1, 0, 0, { type: TerrainType.HeavyWoods, level: 1 }),
      terrain(-1, 0, 0),
    );
    const { container } = renderTile(origin, rows, 0);
    expect(
      container
        .querySelector('[data-ground-edge="fringe"]')
        ?.getAttribute('d')
        ?.match(/M/g),
    ).toHaveLength(1);
  });
});
