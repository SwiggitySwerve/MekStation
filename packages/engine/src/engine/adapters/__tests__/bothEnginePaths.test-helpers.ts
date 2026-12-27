import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { GameSide } from '@/types/gameplay';

interface IBuiltUnit {
  readonly armor: Readonly<Record<string, number>>;
  readonly structure: Readonly<Record<string, number>>;
}

/** The two ways a catalog unit reaches a battle. */
export const enginePaths: readonly [string, (unit: IFullUnit) => IBuiltUnit][] =
  [
    ['compendium adapter', (unit) => adaptUnitFromData(unit)],
    [
      'simulation runner',
      (unit) =>
        runnerConstruction({
          runnerUnitId: 'u1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          fullUnit: unit,
        }).state,
    ],
  ];
