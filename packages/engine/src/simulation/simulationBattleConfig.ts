import type { IGameConfig } from '@/types/gameplay';

import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { prepareUnlinkedBattle } from '@/utils/gameplay/battleOpening';
import { crippleVictoryToken } from '@/utils/gameplay/objectives/crippleCondition';
import { RETREAT_VICTORY_TOKEN } from '@/utils/gameplay/objectives/retreatCondition';

import type { ISimulationConfig } from './core/types';

/** Only facts supported by the autonomous scenario are recorded. */
export function simulationBattleConfig(
  config: ISimulationConfig,
  producerSeed: number,
): IGameConfig {
  const objective = config.objectiveType ?? ScenarioObjectiveType.Destroy;
  return prepareUnlinkedBattle(
    {
      mapRadius: config.mapRadius,
      // The pre-recording runner also accepted -1 for an unbounded request.
      // Store the public zero sentinel and retain the runner's engine ceiling.
      turnLimit: config.turnLimit === -1 ? 0 : config.turnLimit,
      victoryConditions: [
        objective === ScenarioObjectiveType.Destroy ? 'destruction' : objective,
        ...(config.crippleThreshold !== undefined
          ? [crippleVictoryToken(config.crippleThreshold)]
          : []),
        ...(config.forceRetreat ? [RETREAT_VICTORY_TOKEN] : []),
      ],
      optionalRules: config.optionalRules ?? [],
      seed: config.seed,
      ...(config.environmentalConditions
        ? { environmentalConditions: config.environmentalConditions }
        : {}),
    },
    producerSeed,
  );
}
