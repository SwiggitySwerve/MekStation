/**
 * A generated convoy map that is stored as a board opens again as it was, and a
 * board without its road gets the old one.
 */
import { createHash } from 'node:crypto';

import type { IImportedBoard } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import {
  createEncounterGrid,
  hexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { asImportedBoard } from '../asBoard';
import { GENERATOR_VERSION } from '../generate';
import { sizeRefusal } from '../pairs';
import { TRIAL_SITES } from '../trialSites';
import { mapOf } from './maps';
import { savedValley } from './savedValley';

const SITES = Object.values(TRIAL_SITES).flatMap((waters) =>
  Object.values(waters!),
);

const hexesOfGrid = (args: Parameters<typeof createEncounterGrid>[0]) =>
  JSON.stringify([...createEncounterGrid(args).hexes]);

describe.each([5, 8, 12, 17] as const)(
  'a stored convoy map, radius %i',
  (radius) => {
    it.each(['player', 'opponent'] as const)(
      'opens with the hexes it was made with, for the %s’s trucks, on two maps of each site',
      (attacker) => {
        const mission: EncounterMission = { kind: 'convoy', attacker };
        const changed: number[] = [];
        // A landform no hexagon of this size can have has no map to store.
        const sites = SITES.filter((s) => !sizeRefusal(hexagonOf(radius), s));
        for (let seed = 1; seed <= 2 * sites.length; seed++) {
          const recipe = {
            site: sites[seed % sites.length]!,
            seed,
            radius,
            generatorVersion: GENERATOR_VERSION,
          };
          const grid = createEncounterGrid({
            radius,
            recipe,
            mission,
            deployRow: undefined,
          });
          const board = importedBoardSchema.parse(
            JSON.parse(
              JSON.stringify(
                asImportedBoard(
                  hexTerrainFromGrid(grid),
                  hexagonOf(radius),
                  'Saved',
                ),
              ),
            ),
          );
          const again = hexesOfGrid({ radius, board, mission });
          if (again !== JSON.stringify([...grid.hexes])) changed.push(seed);
        }
        expect(changed).toEqual([]);
      },
    );
  },
);

const road = { features: [{ type: TerrainType.Road, level: 1 }] };
const BOARDS: Record<string, IImportedBoard> = {
  flat: asImportedBoard(mapOf(12), hexagonOf(12), 'Flat'),
  hill: asImportedBoard(
    mapOf(12, (q, r) =>
      q === 0 && Math.abs(r) < 4 ? { elevation: 3 } : undefined,
    ),
    hexagonOf(12),
    'Hill',
  ),
  valley: savedValley().board,
  // The trucks' rows are road, but a wall closes the way across.
  rowAndWall: asImportedBoard(
    mapOf(12, (_q, r) =>
      Math.abs(r) === 11 ? road : r === 0 ? { elevation: 3 } : undefined,
    ),
    hexagonOf(12),
    'Row and wall',
  ),
  // A road runs across, but the trucks' row is not road.
  wayOnly: asImportedBoard(
    mapOf(12, (q, r) => (q === -Math.trunc(r / 2) ? road : undefined)),
    hexagonOf(12),
    'Way only',
  ),
};

// The SHA-256 of each grid as `createEncounterGrid` built it at 53852e18c0, for
// the player's convoy and the opponent's.
it.each([
  [
    'flat',
    [
      '2b9961d04d8fd4723e7abe76d3a82b8bef303e18850725951ed6dfd07d5d25e2',
      '854e65e5e1c1d3b7453ba4e1e6889bf05b119767089c117ff05649825a0ca9c4',
    ],
  ],
  [
    'hill',
    [
      '482e3960d7de7faea9e30b8bd552a6035764329617e5fb60a84c302f3bf1e42e',
      'a5db5b70cb9a3b741574b044783fd8732d44953c7b2bea99a2fddc1ef87e9e02',
    ],
  ],
  [
    'valley',
    [
      'bfcfdbbfdd0690f2a0611172974d0227e1e921b665c1fe4e3ab25e4eb4fc5e97',
      'bf2d1760a856c16d1c72b37f479179429580042a619bbc531c72af379bb0f405',
    ],
  ],
  [
    'rowAndWall',
    [
      '181f9f882a48c00fed28153c89e327c128fa1c36589ef3754496dc04f1e26d28',
      'c6d32dce780ed5d33dff3fca92b351a1a726faf45bd8e1aed57e231466490886',
    ],
  ],
  [
    'wayOnly',
    [
      'c9be351add15fb2fe730dae3b81a1e52b5fb2b5ad62682466d0f7d8b983fa60b',
      '360e5ea3cf17f5bc37bcb1cd533daf4432f823c32d2a9d0436d03c8fe70552b4',
    ],
  ],
])('lays today’s road over the %s board', (name, hashes) => {
  const board = BOARDS[name]!;
  expect(
    (['player', 'opponent'] as const).map((attacker) =>
      createHash('sha256')
        .update(
          hexesOfGrid({
            radius: board.radius,
            board,
            mission: { kind: 'convoy', attacker },
          }),
        )
        .digest('hex'),
    ),
  ).toEqual(hashes);
});
