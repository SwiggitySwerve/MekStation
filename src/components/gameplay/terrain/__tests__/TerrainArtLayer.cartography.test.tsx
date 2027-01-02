/**
 * Tests: tactical cartography upgrade for the terrain art layer.
 *
 * Covers the illustrated board: deterministic symbol ids, building
 * rooftop variants, road continuity toward neighbouring roads, drawn
 * textures for terrain without a dedicated visual key, elevation relief
 * and the muted natural palette shared with the 3D view.
 */

import { render } from '@testing-library/react';
import * as React from 'react';

import type { IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  TERRAIN_ART_BASE_FILLS,
  TERRAIN_VISUAL_KEYS,
} from '@/utils/terrain/terrainVisualMap';

import { hexPath, hexToPixel } from '../../HexMapDisplay/renderHelpers';
import { surfaceKindFor } from '../../tabletop/TabletopTile.surface';
import { TerrainArtLayer } from '../TerrainArtLayer';
import {
  roadLinkDirections,
  terrainVariantIndex,
} from '../TerrainCartography.model';
import { TerrainSymbolDefs } from '../TerrainSymbolDefs';

function mk(
  q: number,
  r: number,
  features: IHexTerrain['features'],
  elevation = 0,
): IHexTerrain {
  return { coordinate: { q, r }, elevation, features };
}

function lookupOf(...terrains: IHexTerrain[]): Map<string, IHexTerrain> {
  return new Map(
    terrains.map((t) => [`${t.coordinate.q},${t.coordinate.r}`, t]),
  );
}

function renderLayer(terrain: IHexTerrain, lookup = lookupOf(terrain)) {
  return render(
    <svg>
      <defs>
        <TerrainSymbolDefs />
      </defs>
      <TerrainArtLayer
        hex={terrain.coordinate}
        terrain={terrain}
        terrainLookup={lookup}
      />
    </svg>,
  );
}

function hexToRgbSaturation(hex: string): number {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return 0;
  return (max - min) / (1 - Math.abs(2 * l - 1));
}

describe('terrain symbol defs are deterministic', () => {
  it('uses stable clip ids so repeated renders produce identical markup', () => {
    const first = render(
      <svg>
        <TerrainSymbolDefs />
      </svg>,
    ).container.innerHTML;
    const second = render(
      <svg>
        <TerrainSymbolDefs />
      </svg>,
    ).container.innerHTML;
    expect(first).toBe(second);
  });

  it('keeps one symbol per visual key at the published id', () => {
    const { container } = render(
      <svg>
        <TerrainSymbolDefs />
      </svg>,
    );
    for (const key of TERRAIN_VISUAL_KEYS) {
      expect(container.querySelector(`symbol#terrain-${key}`)).not.toBeNull();
    }
  });
});

describe('building rooftops vary by hex', () => {
  it('chooses a deterministic variant index per hex', () => {
    const indices = new Set<number>();
    for (let q = -3; q <= 3; q++) {
      for (let r = -3; r <= 3; r++) {
        indices.add(terrainVariantIndex({ q, r }, 3));
      }
    }
    expect([...indices].sort()).toEqual([0, 1, 2]);
  });

  it('references a variant symbol that exists while keeping the visual key', () => {
    const hrefs = new Set<string>();
    for (let q = 0; q < 6; q++) {
      const terrain = mk(q, 0, [{ type: TerrainType.Building, level: 2 }]);
      const { getByTestId, container, unmount } = renderLayer(terrain);
      const secondary = getByTestId(`terrain-secondary-${q}-0`);
      expect(secondary.getAttribute('data-visual-key')).toBe('medium-building');
      const href = secondary.getAttribute('href') ?? '';
      expect(container.querySelector(`symbol${href}`)).not.toBeNull();
      hrefs.add(href);
      unmount();
    }
    expect(hrefs.size).toBeGreaterThan(1);
  });
});

describe('road continuity', () => {
  const road = { type: TerrainType.Road, level: 0 };

  it('links only toward neighbouring road, bridge or pavement hexes', () => {
    const center = mk(0, 0, [road]);
    const north = mk(0, -1, [road]);
    const southeast = mk(1, 0, [{ type: TerrainType.Pavement, level: 0 }]);
    const south = mk(0, 1, [{ type: TerrainType.LightWoods, level: 1 }]);
    const lookup = lookupOf(center, north, southeast, south);
    const directions = roadLinkDirections({ q: 0, r: 0 }, lookup);
    expect(directions.length).toBe(2);

    const { container } = renderLayer(center, lookup);
    const segments = container.querySelectorAll(
      '[data-testid^="terrain-road-segment-0-0-"]',
    );
    expect(segments.length).toBe(2);
  });

  it('draws a road hex on illustrated ground instead of a flat fallback', () => {
    const { getByTestId, queryByTestId } = renderLayer(mk(0, 0, [road]));
    expect(
      getByTestId('terrain-base-0-0').getAttribute('data-visual-key'),
    ).toBe('clear');
    expect(queryByTestId('terrain-base-fallback-0-0')).toBeNull();
    expect(getByTestId('terrain-road-0-0')).toBeInTheDocument();
  });

  it('draws no road network on hexes without a road or bridge', () => {
    const { queryByTestId } = renderLayer(
      mk(0, 0, [{ type: TerrainType.Pavement, level: 0 }]),
    );
    expect(queryByTestId('terrain-road-0-0')).toBeNull();
  });
});

describe('drawn textures for terrain without a visual key', () => {
  it.each([
    TerrainType.PlantedField,
    TerrainType.Sand,
    TerrainType.Swamp,
    TerrainType.Snow,
  ])('renders a %s texture over illustrated ground', (type) => {
    const { getByTestId, container } = renderLayer(
      mk(0, 0, [{ type, level: 1 }]),
    );
    const feature = getByTestId('terrain-feature-0-0-' + type);
    expect(feature.getAttribute('href')).toBe(`#terrain-feature-${type}`);
    expect(
      container.querySelector(`symbol#terrain-feature-${type}`),
    ).not.toBeNull();
  });

  it('does not draw minefields, which may be hidden information', () => {
    const { queryByTestId } = renderLayer(
      mk(0, 0, [{ type: TerrainType.Mines, level: 1 }]),
    );
    expect(
      queryByTestId(`terrain-feature-0-0-${TerrainType.Mines}`),
    ).toBeNull();
  });
});

/** Fills covering the whole hex, in paint order, with symbols followed. */
function fullHexFills(terrain: IHexTerrain): string[] {
  const { container, unmount } = renderLayer(terrain);
  const { q, r } = terrain.coordinate;
  const { x, y } = hexToPixel(terrain.coordinate);
  const outline = hexPath(x, y);
  const layer = container.querySelector(
    `[data-testid="terrain-art-${q}-${r}"]`,
  );
  const fills = Array.from(layer?.querySelectorAll('path, use') ?? []).flatMap(
    (node) => {
      if (node.getAttribute('data-testid') === `terrain-shading-${q}-${r}`)
        return [];
      if (node.tagName === 'path')
        return node.getAttribute('d') === outline
          ? [node.getAttribute('fill') ?? '']
          : [];
      const symbol = container.querySelector(
        `symbol${node.getAttribute('href')}`,
      );
      expect(symbol).not.toBeNull();
      return Array.from(
        symbol?.querySelectorAll('rect[width="200"][height="200"]') ?? [],
      ).map((rect) => rect.getAttribute('fill') ?? '');
    },
  );
  unmount();
  return fills;
}

describe('one shared ground colour under the natural texture', () => {
  const road = { type: TerrainType.Road, level: 0 };
  const sand = { type: TerrainType.Sand, level: 1 };

  it.each<[string, IHexTerrain['features']]>([
    ['bare ground', []],
    ['clear', [{ type: TerrainType.Clear, level: 0 }]],
    ['light woods', [{ type: TerrainType.LightWoods, level: 1 }]],
    ['heavy woods', [{ type: TerrainType.HeavyWoods, level: 2 }]],
    ['woods on sand', [sand, { type: TerrainType.LightWoods, level: 1 }]],
    ['road through woods', [road, { type: TerrainType.HeavyWoods, level: 2 }]],
    ['road past a building', [road, { type: TerrainType.Building, level: 2 }]],
    ['light building', [{ type: TerrainType.Building, level: 1 }]],
    ['heavy building', [{ type: TerrainType.Building, level: 3 }]],
    ['hardened building', [{ type: TerrainType.Building, level: 4 }]],
    ['rubble', [{ type: TerrainType.Rubble, level: 0 }]],
    ['rough', [{ type: TerrainType.Rough, level: 0 }]],
    ['pavement', [{ type: TerrainType.Pavement, level: 0 }]],
    ['shallow water', [{ type: TerrainType.Water, level: 1 }]],
    ['deep water', [{ type: TerrainType.Water, level: 2 }]],
    ['sand', [sand]],
    [
      'swamp at the edge of a lake',
      [
        { type: TerrainType.Water, level: 2 },
        { type: TerrainType.Swamp, level: 1 },
      ],
    ],
    [
      'a frozen lake',
      [
        { type: TerrainType.Water, level: 2 },
        { type: TerrainType.Ice, level: 1 },
      ],
    ],
    ['smoke', [{ type: TerrainType.Smoke, level: 1 }]],
  ])(
    'paints %s once and leaves its texture and road clear',
    (_name, features) => {
      // Six hexes reach every rooftop variant.
      for (const q of [0, 1, 2, 3, 4, 5]) {
        const fills = fullHexFills(mk(q, 0, features));
        const { kind, fill } = surfaceKindFor(features);
        const texture = fills.indexOf(`url(#ground-${kind})`);
        expect(texture).toBeGreaterThan(0);
        expect(fills.slice(0, texture)).toEqual([fill]);
        expect(fills.slice(texture + 1)).toEqual([]);
      }
    },
  );

  it('paints a mined hex exactly like the same hex without mines', () => {
    const mines = { type: TerrainType.Mines, level: 1 };
    expect(fullHexFills(mk(0, 0, [mines]))).toEqual(fullHexFills(mk(0, 0, [])));
  });
});

describe('elevation relief', () => {
  it('washes raised ground light and sunken ground dark', () => {
    const raised = renderLayer(mk(0, 0, [], 3));
    expect(
      raised.getByTestId('terrain-relief-0-0').getAttribute('data-relief'),
    ).toBe('raised');
    raised.unmount();
    const sunken = renderLayer(mk(0, 0, [], -2));
    expect(
      sunken.getByTestId('terrain-relief-0-0').getAttribute('data-relief'),
    ).toBe('sunken');
  });

  it('washes high snow and ice cool, high water blue and high grass warm', () => {
    const wash = (type: TerrainType) => {
      const view = renderLayer(mk(0, 0, [{ type, level: 1 }], 12));
      const fill = view.getByTestId('terrain-relief-0-0').getAttribute('fill')!;
      view.unmount();
      const red = Number.parseInt(fill.slice(1, 3), 16);
      return red - Number.parseInt(fill.slice(5, 7), 16);
    };
    expect(wash(TerrainType.Snow)).toBeLessThan(25);
    expect(wash(TerrainType.Ice)).toBeLessThan(25);
    expect(wash(TerrainType.Water)).toBeLessThan(-40);
    expect(wash(TerrainType.Clear)).toBeGreaterThan(50);
  });

  it('leaves level ground unwashed', () => {
    const { queryByTestId } = renderLayer(mk(0, 0, [], 0));
    expect(queryByTestId('terrain-relief-0-0')).toBeNull();
  });
});

describe('muted natural palette', () => {
  it('keeps every ground colour desaturated', () => {
    for (const key of TERRAIN_VISUAL_KEYS) {
      expect(hexToRgbSaturation(TERRAIN_ART_BASE_FILLS[key])).toBeLessThan(
        0.35,
      );
    }
  });

  it('keeps clear ground an olive green rather than a pale pastel', () => {
    const v = TERRAIN_ART_BASE_FILLS.clear.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
    expect(g).toBeGreaterThan(b);
    expect(g).toBeGreaterThanOrEqual(r);
    expect((r + g + b) / 3).toBeLessThan(190);
  });
});

describe('a bunker', () => {
  const building = { type: TerrainType.Building, level: 1 };
  const keyOf = (feature: IHexTerrain['features'][number]) => {
    const { getByTestId, container, unmount } = renderLayer(
      mk(0, 0, [feature]),
    );
    const secondary = getByTestId('terrain-secondary-0-0');
    const href = secondary.getAttribute('href') ?? '';
    expect(container.querySelector(`symbol${href}`)).not.toBeNull();
    const key = secondary.getAttribute('data-visual-key');
    unmount();
    return key;
  };

  it('has a drawing of its own, which a house of its height has not', () => {
    expect(keyOf({ ...building, constructionFactor: 120 })).toBe(
      'bunker-building',
    );
    expect(keyOf({ ...building, constructionFactor: 90 })).toBe(
      'light-building',
    );
    expect(keyOf(building)).toBe('light-building');
  });

  it('stays a bunker when shots have weakened it', () => {
    expect(
      keyOf({ ...building, constructionFactor: 40, buildingId: 'bunker-2-3' }),
    ).toBe('bunker-building');
  });
});
