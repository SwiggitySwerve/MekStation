import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { GameSide } from '@/types/gameplay';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { SimulationRunner } from '../SimulationRunner';
import { type IHydratedUnitData } from '../UnitHydration';

/** One Atlas a side, or another 'Mech; the player's pilot may have abilities. */
export function duel(
  seed: number,
  abilities: readonly string[] = [],
  mech: unknown = atlas,
) {
  const fullUnit = mech as IFullUnit;
  const hydration = new Map<string, IHydratedUnitData>(
    [GameSide.Player, GameSide.Opponent].map((side) => {
      const id = `${side}-1`;
      return [
        id,
        {
          runnerUnitId: id,
          side,
          position: { q: 0, r: 0 },
          fullUnit:
            side === GameSide.Player ? { ...fullUnit, abilities } : fullUnit,
          gunnery: 4,
          piloting: 5,
        },
      ];
    }),
  );
  return new SimulationRunner(
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    hydration,
  ).run({
    seed,
    turnLimit: 10,
    unitCount: { player: 1, opponent: 1 },
    mapRadius: 4,
  }).events;
}
