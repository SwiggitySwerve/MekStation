/**
 * Today's preset maps, pinned hex for hex by the SHA-256 of each map.
 *
 * A changed hash means saved encounters would open on another map; it needs an
 * explicit decision (AGENTS.md, invariants 7 and 8). This test only compares:
 * it never writes presetMaps.pinned.json and has no update flag.
 */
import { createHash } from 'node:crypto';

import { MAP_PRESETS } from '@/constants/scenario/mapPresets';
import { TerrainPreset } from '@/types/encounter';

import { SUPPORTED_MAP_RADII } from '../mapRadii';
import { generateScenarioTerrainMap } from '../scenarioTerrain';
import { createGridFromTerrainPreset } from '../sessionTerrain';
import pinned from './presetMaps.pinned.json';

const SEEDS = [0, 42, 1019, 4294967295];
const MAP_NUMBERS = [undefined, 42, 999999];

const hashOf = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Each map as the code draws it now: every scenario preset at each seed, every terrain preset at each radius and map number. */
function drawnMaps(): ReadonlyMap<string, string> {
  const maps = new Map<string, string>();
  for (const preset of MAP_PRESETS)
    for (const seed of SEEDS)
      maps.set(
        `scenario/${preset.id}/${seed}`,
        hashOf(generateScenarioTerrainMap(preset, seed)),
      );
  for (const terrain of Object.values(TerrainPreset))
    for (const radius of SUPPORTED_MAP_RADII)
      for (const mapNumber of MAP_NUMBERS)
        maps.set(
          `encounter/${terrain}/${radius}/${mapNumber}`,
          hashOf([
            ...createGridFromTerrainPreset(radius, terrain, mapNumber).hexes,
          ]),
        );
  return maps;
}

describe('pinned preset maps', () => {
  const drawn = drawnMaps();
  const expected = new Map(pinned.map(([key, hash]) => [key, hash]));

  it('pins all 128 maps, none missing and none extra', () => {
    expect({
      missing: [...expected.keys()].filter((key) => !drawn.has(key)),
      extra: [...drawn.keys()].filter((key) => !expected.has(key)),
    }).toEqual({ missing: [], extra: [] });
    expect([pinned.length, expected.size, drawn.size]).toEqual([128, 128, 128]);
  });

  it('draws each pinned map as before', () => {
    const changed = [...expected]
      .filter(([key, hash]) => drawn.get(key) !== hash)
      .map(([key]) => key);
    expect(changed).toEqual([]);
  });
});
