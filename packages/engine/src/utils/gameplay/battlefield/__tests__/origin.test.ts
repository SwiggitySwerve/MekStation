/** Where a stored board came from, and when that may still be said. */
import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { importedBoardError } from '@/utils/gameplay/importedBoard';
import {
  boardWords,
  mapGroundWords,
  replacedMapWords,
  terrainSummary,
} from '@/utils/gameplay/terrainSummary';

import { battlefieldOriginSchema, hashHexes, originOf } from '../origin';
import { savedValley } from './savedValley';

const { board, origin } = savedValley();
const [first, ...rest] = board.hexes;
const edited = {
  ...board,
  hexes: [{ ...first!, elevation: first!.elevation + 1 }, ...rest],
};

it('stores the generated valley as a board that passes the check', () => {
  expect(importedBoardError(board)).toBeUndefined();
  expect(board).toMatchObject({ name: 'Generated Map 773832', radius: 17 });
});

it('hashes the same hexes alike in any order of hexes, features and keys', () => {
  const shuffled = {
    radius: board.radius,
    hexes: [...board.hexes].reverse().map((hex) => ({
      features: [...hex.features]
        .reverse()
        .map(({ type, level, ...more }) => ({ ...more, level, type })),
      elevation: hex.elevation,
      coordinate: { r: hex.coordinate.r, q: hex.coordinate.q },
    })),
  };
  const two = {
    radius: 5,
    hexes: [
      {
        coordinate: { q: 0, r: 0 },
        elevation: 0,
        features: [
          { type: TerrainType.Water, level: 1 },
          { type: TerrainType.Ice, level: 1 },
        ],
      },
    ],
  };
  const swapped = {
    ...two,
    hexes: [
      { ...two.hexes[0]!, features: [...two.hexes[0]!.features].reverse() },
    ],
  };
  expect(hashHexes(board)).toMatch(/^[0-9a-f]{8}$/);
  expect(hashHexes(shuffled)).toBe(hashHexes(board));
  expect(hashHexes(swapped)).toBe(hashHexes(two));
  expect(hashHexes(edited)).not.toBe(hashHexes(board));
  expect(hashHexes({ ...board, radius: 12 })).not.toBe(hashHexes(board));
});

it('says Generated Map only for the hexes the recipe made', () => {
  expect(originOf(board, origin)).toEqual(origin);
  expect(boardWords(board, origin)).toBe('Generated Map 773832');
  for (const other of [edited, { ...board, hexes: [] }]) {
    expect(originOf(other, origin)).toBeUndefined();
    expect(boardWords(other, origin)).toBe(
      'MegaMek Board Generated Map 773832',
    );
  }
  expect(boardWords({ ...board, name: 'Ridge' })).toBe('MegaMek Board Ridge');
});

it('calls a board in a lobby by its name only', () => {
  expect(terrainSummary({ board })).toBe('Generated Map 773832');
});

it('keeps an origin of another generator version and reads no nonsense', () => {
  const later = {
    ...origin,
    recipe: { ...origin.recipe, generatorVersion: 99 },
  };
  expect(originOf(board, later)).toEqual(later);
  expect(boardWords(board, later)).toBe('Generated Map 773832');
  for (const nonsense of [
    'valley',
    { ...origin, hexesHash: 'xyz' },
    { ...origin, recipe: { seed: 773832 } },
    { ...origin, recipe: { ...origin.recipe, generatorVersion: 0 } },
    { ...origin, more: true },
    // A map made anew for other start rows would lose them.
    {
      ...origin,
      recipe: {
        ...origin.recipe,
        works: { kind: 'ramparts', holder: 'south' },
      },
    },
  ])
    expect(battlefieldOriginSchema.safeParse(nonsense).success).toBe(false);
});

it('reads no origin whose recipe is for another radius than the board', () => {
  const smaller = { ...origin, recipe: { ...origin.recipe, radius: 12 } };
  expect(originOf(board, smaller)).toBeUndefined();
});

it('words the ground of a map: unusable, its board, else its preset', () => {
  const terrain = TerrainPreset.LightWoods;
  expect(mapGroundWords({ terrain })).toBe('Light Woods');
  expect(mapGroundWords({ terrain, board, origin })).toBe(
    'Generated Map 773832',
  );
  expect(mapGroundWords({ terrain, boardError: 'broken' })).toBe(
    'Unusable Board',
  );
});

it('says which map a generated scenario takes off the encounter', () => {
  expect(replacedMapWords({})).toBeUndefined();
  expect(replacedMapWords({ board, origin })).toBe(
    'This replaces the generated map.',
  );
  // An unreadable board is read back without board or origin.
  for (const map of [{ board }, { board: edited, origin }, { boardError: 'x' }])
    expect(replacedMapWords(map)).toBe('This replaces the loaded board.');
});
