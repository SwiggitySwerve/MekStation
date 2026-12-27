import type { IGameConfig, IGameUnit } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';

export function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
  };
}

export function config(forcedWithdrawal = false): IGameConfig {
  return {
    mapRadius: 5,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
    forcedWithdrawal,
  };
}
