import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GameEventType,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import {
  calculatePhysicalToHit,
  physicalAttackLimbsUsedThisTurn,
  type PhysicalAttackType,
  resolvePhysicalAttack,
} from '@/utils/gameplay/physicalAttacks';
import { withHeadHitEdge } from '@/utils/gameplay/physicalAttacks/resolution';
import {
  allowedInPhysicalWindow,
  canFightEarly,
  isAdjacentEnemy,
  movementAttack,
} from '@/utils/gameplay/physicalTiming';
import { entryAt } from '@/utils/indexed';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { SeededRandom } from '../../core/SeededRandom';

import { buildPhysicalAttackInput } from './physicalAttackInput';
import { applyPhysicalAttackResolution } from './physicalAttackResolution';
import {
  isInactivePhysicalAttackUnit,
  isPronePhysicalAttackBlocked,
  physicalAttackEnemyUnits,
  selectPhysicalAttack,
} from './physicalAttackSelection';

/**
 * A Street Fighter may strike once before the weapon phase
 * (`physicalTiming.ts`): standing, not withdrawing, next to an enemy.
 */
export function canStrikeBeforeShooting(
  state: IGameState,
  unit: IGameState['units'][string],
): boolean {
  return (
    canFightEarly(unit) &&
    !unit.isWithdrawing &&
    !isInactivePhysicalAttackUnit(unit) &&
    Object.values(state.units).some((target) => isAdjacentEnemy(unit, target))
  );
}

export function runPhysicalAttackForUnit(options: {
  readonly currentState: IGameState;
  readonly unitId: string;
  readonly botPlayer?: IAIPlayer;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly random: SeededRandom;
  readonly d6Roller: () => number;
  readonly grid?: IHexGrid;
  readonly movementCapabilitiesByUnit?: ReadonlyMap<
    string,
    IMovementCapability
  >;
  readonly optionalRules?: readonly string[];
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly environmentalConditions?: IEnvironmentalConditions;
  /** The window before shooting, open to Street Fighters only. */
  readonly early?: boolean;
  /** The only types this blow may be; any when absent. */
  readonly attackTypes?: readonly PhysicalAttackType[];
}): { readonly state: IGameState; readonly grid?: IHexGrid } {
  const stored = entryAt(options.currentState.units, options.unitId);
  // The slots as this run has damaged them, which say what the arms still hold.
  const manifest = options.manifestsByUnit?.get(options.unitId);
  const unit = manifest
    ? { ...stored, criticalSlotManifest: manifest }
    : stored;
  if (
    options.early
      ? !canStrikeBeforeShooting(options.currentState, unit)
      : isInactivePhysicalAttackUnit(unit) || struckEarly(options, unit)
  ) {
    return { state: options.currentState, grid: options.grid };
  }

  const enemies = physicalAttackEnemyUnits(options.currentState, unit).filter(
    (target) => !options.early || isAdjacentEnemy(unit, target),
  );
  if (enemies.length === 0) {
    return { state: options.currentState, grid: options.grid };
  }

  // A Street Fighter's attack types are those of the window it is in
  // (a charge or Death From Above only before shooting). Other pilots fight in
  // the one window after shooting, whatever the type.
  const refused = (attackType: PhysicalAttackType) =>
    options.attackTypes?.includes(attackType) === false ||
    isPronePhysicalAttackBlocked(unit, attackType) ||
    (canFightEarly(unit) &&
      !allowedInPhysicalWindow(
        options.early === true,
        movementAttack(unit),
        true,
        attackType,
      ));
  const limbsUsedThisTurn = physicalAttackLimbsUsedThisTurn(
    options.events,
    options.currentState.turn,
    options.unitId,
  );
  const selection = selectPhysicalAttack({
    unit,
    enemies,
    botPlayer: options.botPlayer,
    random: options.random,
    grid: options.grid,
    movementCapabilitiesByUnit: options.movementCapabilitiesByUnit,
    optionalRules: options.optionalRules,
    events: options.events,
    turn: options.currentState.turn,
    attackTypes: options.attackTypes,
    toHitFor: (candidate) => {
      if (refused(candidate.attackType)) return null;
      const { allowed, finalToHit } = calculatePhysicalToHit(
        buildPhysicalAttackInput({
          state: options.currentState,
          grid: options.grid,
          unit,
          selection: candidate,
          optionalRules: options.optionalRules,
          limbsUsedThisTurn,
        }).attackInput,
      );
      return allowed ? finalToHit : null;
    },
  });
  if (!selection) {
    return { state: options.currentState, grid: options.grid };
  }
  if (refused(selection.attackType)) {
    return { state: options.currentState, grid: options.grid };
  }

  const builtAttack = buildPhysicalAttackInput({
    state: options.currentState,
    grid: options.grid,
    unit,
    selection,
    optionalRules: options.optionalRules,
    limbsUsedThisTurn,
  });
  const result = withHeadHitEdge(
    resolvePhysicalAttack(builtAttack.attackInput, options.d6Roller),
    unit,
    selection.target,
    options.currentState.turn,
    options.d6Roller,
  );

  return applyPhysicalAttackResolution({
    state: options.currentState,
    grid: options.grid,
    events: options.events,
    gameId: options.gameId,
    unitId: options.unitId,
    unit,
    target: selection.target,
    attackType: selection.attackType,
    attackInput: builtAttack.attackInput,
    result,
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
    environmentalConditions: options.environmentalConditions,
    effectiveLimb: builtAttack.effectiveLimb,
    declaredTwoHandedZweihander: selection.declaredTwoHandedZweihander,
    selectedINarcPod: selection.selectedINarcPod,
    blockerStepOutDecision: selection.blockerStepOutDecision,
    targetHasINarcPods: builtAttack.targetHasINarcPods,
  });
}

/** An attack declared before shooting is the turn's one melee. */
function struckEarly(
  options: {
    readonly events: readonly IGameEvent[];
    readonly currentState: IGameState;
  },
  unit: IGameState['units'][string],
): boolean {
  return (
    canFightEarly(unit) &&
    options.events.some(
      (event) =>
        event.turn === options.currentState.turn &&
        event.type === GameEventType.PhysicalAttackDeclared &&
        (event.payload as IPhysicalAttackDeclaredPayload).attackerId ===
          unit.id,
    )
  );
}
