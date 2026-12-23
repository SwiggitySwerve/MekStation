import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GamePhase,
  type IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import type { IAIPlayer } from '../../ai/IAIPlayer';

import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { IViolation } from '../../invariants/types';
import { runPhysicalAttackForUnit } from './physicalAttackTurn';
import { createD6Roller, resetPhaseDamage } from './utils';
import { queuePhaseDamagePSRs } from './weaponAttackHitResolution.helpers';

export function runPhysicalAttackPhase(options: {
  state: IGameState;
  botPlayer?: IAIPlayer;
  invariantRunner: InvariantRunner;
  violations: IViolation[];
  events: IGameEvent[];
  gameId: string;
  random: SeededRandom;
  grid?: IHexGrid;
  movementCapabilitiesByUnit?: ReadonlyMap<string, IMovementCapability>;
  optionalRules?: readonly string[];
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  environmentalConditions?: IEnvironmentalConditions;
}): IGameState {
  const {
    botPlayer,
    events,
    gameId,
    grid,
    invariantRunner,
    manifestsByUnit,
    movementCapabilitiesByUnit,
    optionalRules,
    random,
    state,
    violations,
  } = options;
  let currentState = {
    ...resetPhaseDamage(state),
    phase: GamePhase.PhysicalAttack,
  };
  let physicalGrid = grid;
  violations.push(...invariantRunner.runAll(currentState));

  const d6Roller = createD6Roller(random);

  for (const unitId of Object.keys(currentState.units)) {
    const turnResult = runPhysicalAttackForUnit({
      currentState,
      unitId,
      botPlayer,
      events,
      gameId,
      random,
      d6Roller,
      grid: physicalGrid,
      movementCapabilitiesByUnit,
      optionalRules,
      manifestsByUnit,
      environmentalConditions: options.environmentalConditions,
    });
    currentState = turnResult.state;
    physicalGrid = turnResult.grid;
  }

  currentState = queuePhaseDamagePSRs(currentState);
  violations.push(...invariantRunner.runAll(currentState));
  return currentState;
}
