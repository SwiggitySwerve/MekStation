/**
 * One unit's melee in the simulator: it declares in turn order, and the blows
 * of a window resolve after all have been declared.
 */
import type { IAntiMekOrder } from '@/engine/aiLegAttack';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { holdsFireToLeave } from '@/engine/aiHoldFire';
import {
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import { swarmSitsOutPhase } from '@/utils/gameplay/battlearmor/swarm';
import { createPhysicalAttackResolvedEvent } from '@/utils/gameplay/gameEvents';
import { departedTargetReason } from '@/utils/gameplay/gameSessionPhysicalSupport';
import { resolveRuntimePhysicalWeaponUsage } from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';
import {
  calculatePhysicalToHit,
  physicalAttackLimbsUsedThisTurn,
  type PhysicalAttackINarcPodSelection,
  type PhysicalAttackLimb,
  type PhysicalAttackType,
  resolvePhysicalAttack,
} from '@/utils/gameplay/physicalAttacks';
import { limbsOfOrder } from '@/utils/gameplay/physicalAttacks/bothArms';
import {
  chainWhipGripsToCheck,
  rollChainWhipHold,
} from '@/utils/gameplay/physicalAttacks/chainWhip';
import { withHeadHitEdge } from '@/utils/gameplay/physicalAttacks/resolution';
import { withBuildingsAsDeclared } from '@/utils/gameplay/physicalAttacks/terrain';
import {
  allowedInPhysicalWindow,
  canFightEarly,
  isAdjacentEnemy,
  isAntiMekOrder,
  movementAttack,
} from '@/utils/gameplay/physicalTiming';
import { entryAt } from '@/utils/indexed';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';

import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  emitChainWhipRoll,
  emitPhysicalAttackDeclaredEvent,
} from './physicalAttackEvents';
import { buildPhysicalAttackInput } from './physicalAttackInput';
import { applyPhysicalAttackResolution } from './physicalAttackResolution';
import {
  isInactivePhysicalAttackUnit,
  isPronePhysicalAttackBlocked,
  physicalAttackEnemyUnits,
  physicalAttackMovementContext,
  type PhysicalAttackOrder,
  type PhysicalAttackSelection,
  selectPhysicalAttack,
} from './physicalAttackSelection';

export interface IRunnerPhysicalTurnOptions {
  readonly currentState: IGameState;
  readonly unitId: string;
  readonly botPlayer: IAIPlayer;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly d6Roller: () => number;
  readonly grid?: IHexGrid;
  readonly movementCapabilitiesByUnit?: ReadonlyMap<
    string,
    IMovementCapability
  >;
  readonly optionalRules?: readonly string[];
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly environmentalConditions?: IEnvironmentalConditions;
  /** The window before shooting. */
  readonly early?: boolean;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  /** The only types this blow may be; any when absent. */
  readonly attackTypes?: readonly PhysicalAttackType[];
  /** Infantry's order of the weapon phase, already chosen (`aiLegAttack.ts`). */
  readonly antiMek?: IAntiMekOrder;
}

/** A blow as it was declared, waiting for the window to resolve. */
export interface IRunnerPhysicalDeclaration {
  readonly unitId: string;
  /** The attacker as it stood when it declared. */
  readonly attacker: IGameState['units'][string];
  readonly selection: PhysicalAttackSelection;
  readonly built: ReturnType<typeof buildPhysicalAttackInput>;
  readonly limbsUsedThisTurn: readonly PhysicalAttackLimb[];
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
}

/** The unit with its slots as this run has damaged them: what the arms hold. */
function unitNow(
  state: IGameState,
  unitId: string,
  manifestsByUnit: Map<string, CriticalSlotManifest> | undefined,
): IGameState['units'][string] {
  const stored = entryAt(state.units, unitId);
  const manifest = manifestsByUnit?.get(unitId);
  return manifest ? { ...stored, criticalSlotManifest: manifest } : stored;
}

/** What every blow of the unit reads, whatever it is and whoever it strikes. */
function plainSelection(
  options: Pick<
    IRunnerPhysicalTurnOptions,
    'currentState' | 'events' | 'movementCapabilitiesByUnit'
  >,
  unit: IGameState['units'][string],
): Omit<PhysicalAttackSelection, 'attackType' | 'target'> {
  return {
    declaredTwoHandedZweihander: false,
    componentDamage: unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    weaponUsage: resolveRuntimePhysicalWeaponUsage({
      unit,
      unitId: unit.id,
      events: options.events,
      turn: options.currentState.turn,
    }),
    movement: physicalAttackMovementContext({
      unit,
      movementCapabilitiesByUnit: options.movementCapabilitiesByUnit,
    }),
  };
}

const blowsOf = (order: PhysicalAttackOrder): PhysicalAttackSelection[] =>
  limbsOfOrder(order.declaredLimb).map((declaredLimb) => ({
    ...order,
    declaredLimb,
  }));

/**
 * Choose and log this unit's attack: one blow, a punch with each arm, or
 * nothing. No dice are rolled for it.
 */
export function declareRunnerPhysicalAttack(
  options: IRunnerPhysicalTurnOptions,
): readonly IRunnerPhysicalDeclaration[] {
  const state = options.currentState;
  const unit = unitNow(state, options.unitId, options.manifestsByUnit);
  // A swarming squad has no turn in the melee phase.
  if (
    isInactivePhysicalAttackUnit(unit) ||
    swarmSitsOutPhase(unit, state.phase) ||
    (!options.antiMek &&
      holdsFireToLeave(
        { ...options, movementByUnit: options.movementCapabilitiesByUnit },
        options.unitId,
      ))
  )
    return [];

  const enemies = physicalAttackEnemyUnits(state, unit).filter(
    (target) => !options.early || isAdjacentEnemy(unit, target),
  );
  if (enemies.length === 0) return [];

  // A charge or Death From Above is made before shooting by whoever moved for
  // it; a Street Fighter may make any attack then (`physicalTiming.ts`).
  const movement =
    options.early && !canFightEarly(unit) ? movementAttack(unit) : null;
  const attackTypes =
    options.attackTypes ?? (movement ? [movement] : undefined);
  const refused = (attackType: PhysicalAttackType) =>
    options.attackTypes?.includes(attackType) === false ||
    // Leg attacks and swarms are the weapon phase's own orders.
    isAntiMekOrder(attackType) !== (options.antiMek !== undefined) ||
    isPronePhysicalAttackBlocked(unit, attackType) ||
    !allowedInPhysicalWindow(
      options.early === true,
      movementAttack(unit),
      canFightEarly(unit),
      attackType,
    );
  const limbsUsedThisTurn = physicalAttackLimbsUsedThisTurn(
    options.events,
    state.turn,
    options.unitId,
  );
  const inputFor = (selection: PhysicalAttackSelection) =>
    buildPhysicalAttackInput({
      state,
      grid: options.grid,
      unit,
      selection,
      optionalRules: options.optionalRules,
      limbsUsedThisTurn,
    });
  const ordered = options.antiMek && {
    ...plainSelection(options, unit),
    attackType: options.antiMek.attackType,
    target: entryAt(state.units, options.antiMek.targetId),
  };
  const selection =
    ordered ??
    selectPhysicalAttack({
      unit,
      enemies,
      botPlayer: options.botPlayer,
      movementCapabilitiesByUnit: options.movementCapabilitiesByUnit,
      events: options.events,
      turn: state.turn,
      attackTypes,
      shootingStillAhead: options.early
        ? options.weaponsByUnit?.get(options.unitId)
        : undefined,
      toHitFor: (candidate) => {
        if (refused(candidate.attackType)) return null;
        const rolls = blowsOf(candidate).map((blow) =>
          calculatePhysicalToHit(inputFor(blow).attackInput),
        );
        return rolls.every(({ allowed }) => allowed)
          ? Math.max(...rolls.map(({ finalToHit }) => finalToHit))
          : null;
      },
    });
  if (!selection || refused(selection.attackType)) return [];
  return blowsOf(selection).map((blow) =>
    logBlow(options, unit, blow, inputFor(blow), limbsUsedThisTurn),
  );
}

/** Log one blow of the unit as declared. */
function logBlow(
  options: IRunnerPhysicalTurnOptions,
  unit: IGameState['units'][string],
  selection: PhysicalAttackSelection,
  built: IRunnerPhysicalDeclaration['built'],
  limbsUsedThisTurn: readonly PhysicalAttackLimb[],
): IRunnerPhysicalDeclaration {
  const { turn } = options.currentState;
  const selectedINarcPod =
    selection.attackType === 'brush-off'
      ? (selection.selectedINarcPod ?? selection.target.iNarcPods?.[0])
      : undefined;
  const { allowed, finalToHit } = calculatePhysicalToHit(built.attackInput);
  emitPhysicalAttackDeclaredEvent({
    events: options.events,
    gameId: options.gameId,
    turn,
    attackerId: options.unitId,
    targetId: selection.target.id,
    attackType: selection.attackType,
    limb: built.effectiveLimb,
    toHitNumber: allowed ? finalToHit : Infinity,
    twoHandedZweihander: selection.declaredTwoHandedZweihander,
    selectedINarcPod,
    blockerStepOutDecision: selection.blockerStepOutDecision,
  });
  return {
    unitId: options.unitId,
    attacker: unit,
    selection,
    built,
    limbsUsedThisTurn,
    selectedINarcPod,
  };
}

/**
 * Why a declared blow cannot land any more, if it cannot. A blow by a unit
 * that an earlier one destroyed or dropped still lands as declared
 * (TWGameManager.java:12233-12240). One whose target is gone does not, nor
 * one that an earlier blow moved out of reach (being shoved into a building is
 * not that, `withBuildingsAsDeclared`), nor a charge or Death From
 * Above by a unit now prone, as in `resolvePhysicalAttackDeclaration`.
 */
function voidReason(
  options: IRunnerPhysicalTurnOptions,
  declaration: IRunnerPhysicalDeclaration,
  unit: IGameState['units'][string],
  target: IGameState['units'][string],
): string | undefined {
  const gone = departedTargetReason(target);
  if (gone) return gone;
  const { selection, limbsUsedThisTurn } = declaration;
  const moved = (now: typeof unit, then: typeof unit) =>
    now.position.q !== then.position.q || now.position.r !== then.position.r;
  const charging =
    selection.attackType === 'charge' || selection.attackType === 'dfa';
  if (
    !moved(target, selection.target) &&
    !moved(unit, declaration.attacker) &&
    !(charging && unit.prone)
  )
    return undefined;
  const { attackInput } = buildPhysicalAttackInput({
    state: options.currentState,
    grid: options.grid,
    unit,
    selection: { ...selection, target },
    optionalRules: options.optionalRules,
    limbsUsedThisTurn,
  });
  return calculatePhysicalToHit(
    withBuildingsAsDeclared(
      attackInput,
      options.grid,
      declaration.attacker,
      selection.target,
    ),
  ).restrictionReasonCode;
}

/** Roll a declared blow and apply it to the battle as it now stands. */
export function resolveRunnerPhysicalAttack(
  options: IRunnerPhysicalTurnOptions,
  declaration: IRunnerPhysicalDeclaration,
): { readonly state: IGameState; readonly grid?: IHexGrid } {
  const { built, selection, unitId } = declaration;
  const state = options.currentState;
  const unit = unitNow(state, unitId, options.manifestsByUnit);
  const target = entryAt(state.units, selection.target.id);
  const reason = voidReason(options, declaration, unit, target);
  if (reason) {
    options.events.push(
      createPhysicalAttackResolvedEvent(
        options.gameId,
        options.events.length,
        state.turn,
        unitId,
        target.id,
        selection.attackType,
        0,
        Infinity,
        false,
        undefined,
        reason,
      ),
    );
    return { state, grid: options.grid };
  }
  const result = withHeadHitEdge(
    resolvePhysicalAttack(built.attackInput, options.d6Roller),
    unit,
    target,
    state.turn,
    options.d6Roller,
  );

  return applyPhysicalAttackResolution({
    state,
    grid: options.grid,
    events: options.events,
    gameId: options.gameId,
    unitId,
    unit,
    target,
    attackType: selection.attackType,
    attackInput: built.attackInput,
    result,
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
    environmentalConditions: options.environmentalConditions,
    effectiveLimb: built.effectiveLimb,
    selectedINarcPod: declaration.selectedINarcPod,
    blockerStepOutDecision: selection.blockerStepOutDecision,
    targetHasINarcPods: built.targetHasINarcPods,
  });
}

/** Rolls to keep each older chain whip grip as the physical phase ends. */
export function resolveRunnerChainWhipHolds(
  options: Omit<IRunnerPhysicalTurnOptions, 'unitId'>,
): IGameState {
  return chainWhipGripsToCheck(options.currentState).reduce((state, holder) => {
    const unit = unitNow(state, holder.id, options.manifestsByUnit);
    const target =
      state.units[entryAt(state.units, holder.id).grappledUnitId ?? ''];
    if (!target) return state;
    const { attackInput } = buildPhysicalAttackInput({
      state,
      grid: options.grid,
      unit,
      optionalRules: options.optionalRules,
      selection: {
        ...plainSelection({ ...options, currentState: state }, unit),
        attackType: 'grapple',
        target,
      },
    });
    return emitChainWhipRoll(
      options.events,
      options.gameId,
      state,
      rollChainWhipHold(attackInput, unit, target, options.d6Roller),
    );
  }, options.currentState);
}
