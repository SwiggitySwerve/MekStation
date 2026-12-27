import type { UnitHydrationMap } from '@/simulation/runner/SimulationRunnerState';

import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import { GameSide, type IGameEvent, type IGameUnit } from '@/types/gameplay';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

/** A catalog unit a side, as the simulator receives them. */
export function catalogHydration(
  files: readonly [string, string],
  units: readonly IGameUnit[],
  gunnery: number,
): UnitHydrationMap {
  return new Map(
    [GameSide.Player, GameSide.Opponent].map((side, index) => {
      const runnerUnitId = `${side}-1`;
      return [
        runnerUnitId,
        {
          runnerUnitId,
          side,
          position: { q: 0, r: index === 0 ? -2 : 2 },
          fullUnit: readCatalogUnit(files[index]),
          gunnery,
          piloting: 5,
          sourceUnit: units[index],
        },
      ];
    }),
  );
}

/** A catalog unit and another of its kind, as the simulator receives them. */
export function duelHydration(file: string): UnitHydrationMap {
  const { units } = catalogBattle(file, 4, file).session.getSession();
  return catalogHydration([file, file], units, 4);
}

/** Eight turns of the simulator between the two hydrated units. */
export function simulatedEvents(
  seed: number,
  hydration: UnitHydrationMap,
): readonly IGameEvent[] {
  return new SimulationRunner(
    seed,
    undefined,
    undefined,
    undefined,
    undefined,
    hydration,
  ).run({
    seed,
    mapRadius: 5,
    turnLimit: 8,
    unitCount: { player: 1, opponent: 1 },
  }).events;
}

/** A simulated battle of a catalog unit against another of its kind. */
export function simulatedDuel(
  seed: number,
  file: string,
): readonly IGameEvent[] {
  return simulatedEvents(seed, duelHydration(file));
}
