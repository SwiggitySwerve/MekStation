import type { IGameConfig } from '@/types/gameplay/GameSessionInterfaces';

import { boardOfBattle, recordOfSize } from './boardShape';

export function copyStringList(
  values: readonly string[] | undefined,
  fallback: readonly string[],
): readonly string[] {
  if (!Array.isArray(values)) {
    return [...fallback];
  }
  return values.filter((entry): entry is string => typeof entry === 'string');
}

export function cloneRecoveredGameConfig(
  config: IGameConfig,
  fallback?: Pick<
    IGameConfig,
    'seed' | 'environmentalConditions' | 'victoryConditions'
  >,
): IGameConfig {
  const seed = config.seed === undefined ? fallback?.seed : config.seed;
  const environmentalConditions =
    config.environmentalConditions ?? fallback?.environmentalConditions;
  return {
    ...(config.houseRules ? { houseRules: config.houseRules } : {}),
    ...recordOfSize(boardOfBattle(config)),
    turnLimit: config.turnLimit,
    victoryConditions: copyStringList(
      config.victoryConditions,
      fallback?.victoryConditions ?? [],
    ),
    optionalRules: copyStringList(config.optionalRules, []),
    ...(config.neuralInterfaceMode !== undefined
      ? { neuralInterfaceMode: config.neuralInterfaceMode }
      : {}),
    ...(config.fogOfWar !== undefined ? { fogOfWar: config.fogOfWar } : {}),
    ...(config.fogDetail !== undefined ? { fogDetail: config.fogDetail } : {}),
    ...(config.deployRow !== undefined ? { deployRow: config.deployRow } : {}),
    ...(environmentalConditions !== undefined
      ? { environmentalConditions: { ...environmentalConditions } }
      : {}),
    ...(config.encounterId !== undefined
      ? { encounterId: config.encounterId }
      : {}),
    ...(config.campaignId !== undefined
      ? { campaignId: config.campaignId }
      : {}),
    ...(config.contractId !== undefined
      ? { contractId: config.contractId }
      : {}),
    ...(config.scenarioId !== undefined
      ? { scenarioId: config.scenarioId }
      : {}),
    ...(config.forcedWithdrawal !== undefined
      ? { forcedWithdrawal: config.forcedWithdrawal }
      : {}),
    ...(seed !== undefined ? { seed } : {}),
  };
}
