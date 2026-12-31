import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

import { boardOf } from '../board';
import { crossingGround, routesAcross, stepsOn } from '../crossing';
import { isStart } from '../draft';
import { generateBattlefield } from '../generate';
import { guaranteeFaults } from '../guarantees';
import { mainGround } from '../lanes';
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
  const board = boardOf(radius);
  const main = mainGround(board, stepsOn(hexes, radius, 'wheeled'));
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
    it('makes 40 valleys that meet every guarantee', () => {
      let cutOff = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const { hexes } = make(seed, radius);
        expect(hexes).toHaveLength(boardOf(radius).count);
        expect({ seed, faults: guaranteeFaults(hexes, radius) }).toEqual({
          seed,
          faults: [],
        });
        const { board, moves } = crossingGround(hexes, radius);
        expect(routesAcross(board, moves.wheeled, 1)).toBe(1);
        cutOff += joinedShares(hexes, radius).filter((s) => s < 0.55).length;
        const dry = hexes.filter(
          ({ features }) =>
            !features.some(({ type }) => type === TerrainType.Water),
        );
        expect(Math.min(...dry.map((hex) => hex.elevation))).toBe(0);
      }
      // Joining the rows is best effort: a few of the 80 may stay cut off.
      expect(cutOff).toBeLessThanOrEqual(6);
    });

    it('gives the same hexes again, whatever was made in between', () => {
      const first = make(7, radius).hexes;
      for (let seed = 100; seed < 120; seed++) make(seed, radius === 5 ? 8 : 5);
      expect(make(7, radius).hexes).toEqual(first);
    });
  },
);

// Wheels and tracks may not use ice over water, only over a ford.
it('opens a way over a frozen river', () => {
  const frozen = { ...SITE, water: 'frozen_river', celsius: -20 } as const;
  for (let seed = 1; seed <= 10; seed++) make(seed, 8, frozen);
});

// Until step 28 is merged nobody has stored a generated map, so a step that
// changes maps on purpose updates these hashes and says why in its pull
// request. From step 28 on it also raises GENERATOR_VERSION.
it.each([
  [5, [3622742073, 625379289, 3646537676]],
  [8, [1749315304, 4262896380, 2005934359]],
  [12, [1377907415, 2866364630, 3604020196]],
  [17, [215871211, 3266805893, 2344077666]],
] as const)('makes the pinned maps at radius %i', (radius, hashes) => {
  expect(
    [1, 2, 3].map((seed) =>
      identitySeed(JSON.stringify(make(seed, radius).hexes)),
    ),
  ).toEqual(hashes);
});
