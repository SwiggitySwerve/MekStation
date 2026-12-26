/**
 * The server draws no enemy that would die in the battle's own air: pirates
 * field IndustrialMechs without sealing or with engines that need air.
 */
import type { AtmosphereCondition } from '@/types/gameplay/EnvironmentalConditions';

import {
  missionBattleTerms,
  selectBattleOpponents,
} from '@/lib/campaign/encounter/battleOpponents';
import { loadStarMap } from '@/lib/starmap/starMap';

import { opponentCanFight } from '../opponentCanFight';

// The enemy is drawn from the faction tables, loaded with the star map.
beforeAll(loadStarMap);

const needsAir = (unitRef: string) =>
  !(opponentCanFight({ atmosphere: 'vacuum' })?.(unitRef) ?? true);

const drawPirates = (seed: number, atmosphere?: AtmosphereCondition) =>
  selectBattleOpponents({
    battle: missionBattleTerms('raid', undefined, '3025-01-01'),
    equipment: undefined,
    lances: undefined,
    playerBV: 900,
    playerUnits: 1,
    seed: `campaign-${seed}`,
    canFight: opponentCanFight({ atmosphere }),
  }).map(({ unitRef }) => unitRef);

const SEEDS = Array.from({ length: 60 }, (_, seed) => seed);

it.each(['vacuum', 'trace'] as const)(
  'draws nobody who needs air in %s',
  (air) => {
    // The same draws in ordinary air do meet such units.
    expect(SEEDS.flatMap((seed) => drawPirates(seed)).some(needsAir)).toBe(
      true,
    );
    const drawn = SEEDS.map((seed) => drawPirates(seed, air));
    expect(drawn.flat().filter(needsAir)).toEqual([]);
    expect(drawn.every(({ length }) => length > 0)).toBe(true);
  },
);

it('leaves the draw alone in thin air', () => {
  expect(SEEDS.map((seed) => drawPirates(seed, 'thin'))).toEqual(
    SEEDS.map((seed) => drawPirates(seed)),
  );
});
