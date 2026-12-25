import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { getShutdownTN } from '@/constants/heat';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';
import { techOfficerHeatModifier } from '@/utils/gameplay/crewSeats';
import {
  hasPilotingAptitude,
  rollSkillDice,
} from '@/utils/gameplay/naturalAptitude';
import {
  canAttemptHeatStartup,
  canRollHeatStartup,
} from '@/utils/gameplay/shutdownStartup';

import { createGameEvent } from './utils';

interface IApplyRunnerStartupAttemptOptions {
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly turn: number;
  readonly events?: IGameEvent[];
  readonly gameId?: string;
  readonly d6Roller?: D6Roller;
  readonly hotDogTargetNumberModifier?: number;
}

export function applyRunnerStartupAttempt(
  options: IApplyRunnerStartupAttemptOptions,
): IUnitGameState {
  const {
    d6Roller,
    events,
    gameId,
    heat,
    hotDogTargetNumberModifier = 0,
    turn,
    unit,
    unitId,
  } = options;
  if (!canAttemptHeatStartup(unit, heat)) {
    return unit;
  }

  const targetNumber = getShutdownTN(
    heat,
    hotDogTargetNumberModifier + techOfficerHeatModifier(unit),
  );
  const requiresRoll = canRollHeatStartup(unit, targetNumber);
  if (requiresRoll && !d6Roller) {
    return unit;
  }

  const autoRestart = targetNumber === 0;
  const rolls =
    requiresRoll && d6Roller
      ? rollSkillDice(d6Roller, hasPilotingAptitude(unit.abilities)).dice
      : [];
  const roll = rolls.reduce((total, die) => total + die, 0);
  const success = autoRestart || roll >= targetNumber;

  if (events && gameId) {
    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.StartupAttempt,
        turn,
        GamePhase.Heat,
        {
          unitId,
          targetNumber,
          roll,
          success,
          ...(rolls.length > 0 ? { rolls } : {}),
        },
        unitId,
      ),
    );
  }

  return {
    ...unit,
    shutdown: success ? false : unit.shutdown,
  };
}
