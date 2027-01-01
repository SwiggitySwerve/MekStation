import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { boardOf } from '../board';
import { stepsOn } from '../crossing';
import { isStart } from '../draft';
import { uneven } from '../evenness';
import {
  battlefieldOf,
  GENERATOR_VERSION,
  generateBattlefield,
} from '../generate';
import { makeGround } from '../ground';
import { guaranteeFaults } from '../guarantees';
import { mainGround } from '../lanes';
import { mixSeed } from '../mixSeed';
import { TRIAL_SITES } from '../trialSites';

const SITE = TRIAL_SITES.valley!.river!;

const make = (seed: number, radius: BattlefieldRadius, site = SITE) => {
  const result = generateBattlefield({ site, seed, radius });
  if (!result.ok)
    throw new Error(`seed ${seed}: ${JSON.stringify(result.faults)}`);
  return result.battlefield;
};

/**
 * For each start row, the share of its hexes without deep water that lie on the
 * main ground of wheels.
 */
const joinedShares = (
  hexes: ReturnType<typeof make>['hexes'],
  radius: number,
) => {
  const board = boardOf(hexagonOf(radius));
  const main = mainGround(board, stepsOn(hexes, hexagonOf(radius), 'wheeled'));
  return [1, -1].map((side) => {
    const row = hexes
      .filter(
        ({ features }) =>
          !features.some((f) => f.type === TerrainType.Water && f.level > 0),
      )
      .map(({ coordinate }) => board.at(coordinate.q, coordinate.r))
      .filter((i) => isStart(board, i, side));
    return row.filter((i) => main.has(i)).length / row.length;
  });
};

describe.each(SUPPORTED_MAP_RADII)(
  'generateBattlefield, radius %i',
  (radius) => {
    // The larger boards take longer, so they get fewer.
    const seeds = radius > 8 ? 15 : 40;
    it(`makes ${seeds} valleys that meet every guarantee`, () => {
      let cutOff = 0;
      for (let seed = 1; seed <= seeds; seed++) {
        const battlefield = make(seed, radius);
        const { hexes, tries } = battlefield;
        if (!battlefield.uneven) {
          // The ground of the try that won, as it was judged.
          const random = new SeededRandom(mixSeed(seed, tries - 1));
          expect(
            uneven(makeGround(SITE, hexagonOf(radius), random)),
          ).toBeLessThanOrEqual(1);
        }
        expect(hexes).toHaveLength(boardOf(hexagonOf(radius)).count);
        expect({
          seed,
          faults: guaranteeFaults(hexes, hexagonOf(radius)),
        }).toEqual({
          seed,
          faults: [],
        });
        cutOff += joinedShares(hexes, radius).filter((s) => s < 0.55).length;
        const dry = hexes.filter(
          ({ features }) =>
            !features.some(({ type }) => type === TerrainType.Water),
        );
        expect(Math.min(...dry.map((hex) => hex.elevation))).toBe(0);
      }
      expect(cutOff).toBe(0);
    });

    it('gives the same hexes again, whatever was made in between', () => {
      const first = make(7, radius).hexes;
      for (let seed = 100; seed < 120; seed++) make(seed, radius === 5 ? 8 : 5);
      expect(make(7, radius).hexes).toEqual(first);
    });
  },
);

// Wheels and tracks may not use ice over water, only over a ford.
it('makes the map of one recipe object only once', () => {
  const recipe = {
    site: TRIAL_SITES.valley!.river!,
    seed: 7,
    radius: 5,
    generatorVersion: GENERATOR_VERSION,
  } as const;
  const first = battlefieldOf(recipe, undefined);
  expect(battlefieldOf(recipe, undefined)).toBe(first);
  expect(first).toEqual(generateBattlefield(recipe));
  expect(battlefieldOf({ ...recipe, seed: 8 }, undefined)).not.toEqual(first);
});

it('opens a way over a frozen river', () => {
  const frozen = { ...SITE, water: 'frozen_river', celsius: -20 } as const;
  for (let seed = 1; seed <= 10; seed++) make(seed, 8, frozen);
});

// Until step 28 is merged nobody has stored a generated map, so a step that
// changes maps on purpose updates these hashes and says why in its pull
// request. From step 28 on it also raises GENERATOR_VERSION.
it.each([
  [5, [3622742073, 625379289, 3646537676]],
  [8, [1749315304, 4262896380, 1390917878]],
  [12, [1377907415, 2866364630, 3604020196]],
  [17, [215871211, 3266805893, 4248565118]],
] as const)('makes the pinned maps at radius %i', (radius, hashes) => {
  expect(
    [1, 2, 3].map((seed) =>
      identitySeed(JSON.stringify(make(seed, radius).hexes)),
    ),
  ).toEqual(hashes);
});
