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
import {
  createEncounterGrid,
  createGridFromTerrainPreset,
} from '../sessionTerrain';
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

/**
 * The radius and, where it is not the usual one of a convoy, the deploy row of
 * each pinned convoy board: a map size, the row of hidden deployment and a
 * hosted radius that is none of the four map sizes.
 */
const CONVOY_BOARDS = [
  { radius: 12 },
  { radius: 17, deployRow: 16 },
  { radius: 10 },
] as const;

const CONVOY_HASHES = [
  [
    'clear',
    'player',
    [
      '2b9961d04d8fd4723e7abe76d3a82b8bef303e18850725951ed6dfd07d5d25e2',
      'edf4cf1c773433ec3e363f942bc3b4e7ede198d7c7134976a9f116961241ed09',
      '965d34a5f15d28060766dea68f011c3dedc9da9ccc19c11c481cf867b4890ab6',
    ],
  ],
  [
    'clear',
    'opponent',
    [
      '854e65e5e1c1d3b7453ba4e1e6889bf05b119767089c117ff05649825a0ca9c4',
      '4913f3405f6a31af6ff54b768ca4e8098dcebc336b4f8050c0549ee3f3868132',
      '90644026e3aa71d41d144e550725cbff95fb2f3f33887e3f7006b049622bd1c5',
    ],
  ],
  [
    'light_woods',
    'player',
    [
      '81d1b259536373eedef0ed519a36baa867183155c6e6657504846d55f4b5f31a',
      '5193d5d2795cb35786c2c59390f60bfe630bec3f4f5aceca88eac9a5b0a7260d',
      '47614c9eebda3a953d6a75b4a685f5c81f6e9c7656e2f2eea7a780c057393214',
    ],
  ],
  [
    'light_woods',
    'opponent',
    [
      '6c1c8b76155899045dd888c614c5436ee5a3db30f6b00e5f66d05be8ea27036f',
      '919f906be526182355a2866af0cef1c7da39185e8c9fccb730787235a70055bb',
      '279c3755b6a6d5f9d0b34f96ea543e7c7a78519a1e49e1abb4d0e7365ae6109e',
    ],
  ],
  [
    'heavy_woods',
    'player',
    [
      'd4ecf11d8dabcc3aa87be675d9a7472b14d58174a4f1bde08c017de7b1626697',
      '5c73e4d04a37bcc4f4b5f680a81cc6a52e47992cd72ca35fd172c2d1847654f8',
      '7e9f13bc10cbfe187916f2192c9b91f6db50857fa258f64a85f0b201154f163b',
    ],
  ],
  [
    'heavy_woods',
    'opponent',
    [
      '232152f9e61d671d9f07e341e7eaa8003b0ea69742a909f867744ff95c1b73d4',
      '866ff5e74ddfcf2f43e144ad62f12746ead0d4a5e295c02a5f26f9ac5bafb176',
      '5ee7f7e5aa0717072af3e88f87f90275a41235582e62c501917a74c20a319bd5',
    ],
  ],
  [
    'urban',
    'player',
    [
      'df6a1e7c0e02d407505bbd6517228a6e832d59c26da7ef890c88375f0e4f1a19',
      '859a037b5f7ce522e1a2b9cfe5777d7ba9bd201d59b1a4fc8fedebf3637491df',
      '7c857a201bb6b8b019688a3b0a8b9be2b7f2fd8d0f3d8929bacfe0d6b28f7252',
    ],
  ],
  [
    'urban',
    'opponent',
    [
      '7ff7c47eb60b333acd4a3303397b47f8cc0b15cb0d9b8b9add64e755331b6433',
      '9ac08d0e4b5261869ca31fde960ee6ecbd8fd7143edb93dbe18127c5145ca2d4',
      '7f44c0d8ebff7506dd1083c8aba1c177def434d3dfe4c148e776ed5f5996aa71',
    ],
  ],
  [
    'rough',
    'player',
    [
      '4e2cc1c51c6de732d3283ee59451d29d7457fc9e9f80fb3e026d206f7c03764e',
      '05f55404150561f58c9e55750a4801797e1f98dccf5f35a50516203fd71af5c0',
      '2ddd10476dd6437fadbeba7f4582c78abffebcd562b40ef51e2513835c7b083f',
    ],
  ],
  [
    'rough',
    'opponent',
    [
      'be87d2091cb58298e812a26a25a4d34ff7c082c950b41331a577c6ef746296a2',
      '72ffe783a223990abd022602048df9a689527a515aded4cc7a5516dfca607920',
      'e76316e9e02bb7cf44b3d82c3057e58e73492d03891246796c1af3e75be481d7',
    ],
  ],
] as const;

/** A hosted radius that is none of the four map sizes, without a mission. */
const HOSTED_HASHES = [
  ['clear', '8cd82646d6d9b81760a9faaf3c00bbd450acdfb9a349e9038e5f0ca045b94367'],
  [
    'light_woods',
    '2659e1b9340dbe2dd3d915c945d03103325dd598ab7b798ad482c58a8e97d9be',
  ],
  [
    'heavy_woods',
    '1cc9fa7018533ddd5494944181898f2a9075300f6c413f606ebb589e75df97f4',
  ],
  ['urban', '34f4858bf096efff3768790ed9e85c55833084ff1549d75cac012109e65fcc52'],
  ['rough', '90294bfb305b85c54f0422480043123da8ccb468689e16769509dc2d91b45d50'],
] as const;

const gridHash = (args: Parameters<typeof createEncounterGrid>[0]) =>
  hashOf([...createEncounterGrid(args).hexes]);

describe('pinned encounter grids', () => {
  it.each(CONVOY_HASHES)(
    'lays the convoy road over %s for the %s as before',
    (terrain, attacker, hashes) => {
      const mission = { kind: 'convoy', attacker } as const;
      expect(
        CONVOY_BOARDS.map((board) => gridHash({ ...board, terrain, mission })),
      ).toEqual(hashes);
    },
  );

  it.each(HOSTED_HASHES)('draws %s at radius 10 as before', (terrain, hash) => {
    expect(gridHash({ radius: 10, terrain })).toBe(hash);
  });
});
