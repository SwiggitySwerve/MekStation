import type { UnitHydrationMap } from '@/simulation/runner/SimulationRunnerState';

import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import { GameSide, type IGameEvent } from '@/types/gameplay';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

/** A catalog unit and another of its kind, as the simulator receives them. */
export function duelHydration(file: string): UnitHydrationMap {
  const { units } = catalogBattle(file, 4, file).session.getSession();
  return new Map(
    [GameSide.Player, GameSide.Opponent].map((side, index) => {
      const runnerUnitId = `${side}-1`;
      return [
        runnerUnitId,
        {
          runnerUnitId,
          side,
          position: { q: 0, r: index === 0 ? -2 : 2 },
          fullUnit: readCatalogUnit(file),
          gunnery: 4,
          piloting: 5,
          sourceUnit: units[index],
        },
      ];
    }),
  );
}

/** A simulated battle of a catalog unit against another of its kind. */
export function simulatedDuel(
  seed: number,
  file: string,
): readonly IGameEvent[] {
  return new SimulationRunner(
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    duelHydration(file),
  ).run({
    seed,
    mapRadius: 5,
    turnLimit: 8,
    unitCount: { player: 1, opponent: 1 },
  }).events;
}
