import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GamePhase,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import {
  BASE_ALLOWED_PHYSICAL_ATTACKS,
  getAllowedPhysicalAttackCount,
  physicalAttackDeclarationsForTurn,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import { unitAbilityIds } from '@/utils/gameplay/spaModifiers/canonicalize';
import { entryAt } from '@/utils/indexed';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { SeededRandom } from '../../core/SeededRandom';
import type { InvariantRunner } from '../../invariants/InvariantRunner';
import type { IViolation } from '../../invariants/types';

import {
  canStrikeBeforeShooting,
  runPhysicalAttackForUnit,
} from './physicalAttackTurn';
import { runPSRPhase } from './postCombatPsr';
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
  early?: boolean;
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
    const strike = (attackTypes?: readonly PhysicalAttackType[]) => {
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
        early: options.early,
        attackTypes,
      });
      currentState = turnResult.state;
      physicalGrid = turnResult.grid;
    };
    const from = events.length;
    strike();
    const [first] = physicalAttackDeclarationsForTurn(
      events.slice(from),
      currentState.turn,
      unitId,
    );
    // A Melee Master's second blow is the other of a kick and a punch, as in
    // `runInteractiveSessionPhysicalAI`.
    if (
      first &&
      !options.early &&
      getAllowedPhysicalAttackCount(
        unitAbilityIds(entryAt(currentState.units, unitId)),
      ) > BASE_ALLOWED_PHYSICAL_ATTACKS
    ) {
      strike([first.attackType === 'punch' ? 'kick' : 'punch']);
    }
  }

  currentState = queuePhaseDamagePSRs(currentState);
  violations.push(...invariantRunner.runAll(currentState));
  return currentState;
}

/**
 * Street Fighters strike before the weapon phase, then the piloting checks of
 * that window are rolled. With no such pilot next to an enemy this returns the
 * state as it was: no events and no dice.
 */
export function runEarlyPhysicalAttackPhase(
  options: Parameters<typeof runPhysicalAttackPhase>[0],
): IGameState {
  const { state } = options;
  const anyone = Object.values(state.units).some((unit) =>
    canStrikeBeforeShooting(state, unit),
  );
  if (!anyone) return state;
  return runPSRPhase({
    ...options,
    state: runPhysicalAttackPhase({ ...options, early: true }),
  });
}
