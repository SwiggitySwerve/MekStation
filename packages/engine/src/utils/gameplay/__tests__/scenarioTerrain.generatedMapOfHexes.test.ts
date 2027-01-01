/** Hexes counted from the middle, and the corner count of a generated map. */
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { centeredScenarioTiles, generatedMapOfHexes } from '../scenarioTerrain';

it.each(SUPPORTED_MAP_RADII)(
  'counts from a corner and back at radius %i',
  (radius) => {
    const hex = (q: number, r: number): IHexTerrain => ({
      coordinate: { q, r },
      elevation: 1,
      features: [{ type: TerrainType.Rough, level: 1 }],
    });
    const middle = [hex(0, 0), hex(-radius, radius), hex(radius, -radius)];
    const map = generatedMapOfHexes(middle, radius);
    expect(map.grid.map((tile) => tile.coordinate)).toEqual([
      { q: radius, r: radius },
      { q: 0, r: 2 * radius },
      { q: 2 * radius, r: 0 },
    ]);
    expect(centeredScenarioTiles(radius, map)).toEqual(middle);
  },
);
