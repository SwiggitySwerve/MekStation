import { smallUnitMeleeTypes } from '@/engine/aiLegAttack';
import {
  type IGameEvent,
  type IGameState,
  type IMovementCapability,
  type IPhysicalDominoStepOutDecisionPayload,
  MovementType,
} from '@/types/gameplay';
import {
  resolveRuntimePhysicalWeaponUsage,
  type IRuntimePhysicalWeaponUsage,
} from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { clearingTakesAttacks } from '@/utils/gameplay/movement/jamClearingMove';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  type IPhysicalAttackInput,
  type PhysicalAttackINarcPodSelection,
  type PhysicalAttackLimb,
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { PhysicalAttackUnit } from './physicalAttackResolutionTypes';

import {
  DEFAULT_COMPONENT_DAMAGE,
  DEFAULT_PILOTING,
  DEFAULT_TONNAGE,
} from '../SimulationRunnerConstants';
import { toAIUnitState } from '../SimulationRunnerSupport';

type PhysicalAttackComponentDamage = IPhysicalAttackInput['componentDamage'];

type PhysicalAttackWeaponUsage = Omit<
  IRuntimePhysicalWeaponUsage,
  'weaponLocationById'
>;

interface PhysicalAttackMovementContext {
  readonly hexesMoved: number;
  readonly attackerRanThisTurn: boolean;
  readonly attackerJumpedThisTurn: boolean;
  readonly attackerJumpMP?: number;
  /** The jump MP of the working jets, which a jump jet attack counts. */
  readonly attackerJumpJetMP?: number;
}

export interface PhysicalAttackSelection {
  readonly attackType: PhysicalAttackType;
  readonly target: PhysicalAttackUnit;
  readonly declaredLimb?: PhysicalAttackLimb;
  readonly declaredTwoHandedZweihander: boolean;
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
  readonly blockerStepOutDecision?: IPhysicalDominoStepOutDecisionPayload;
  readonly componentDamage: PhysicalAttackComponentDamage;
  readonly weaponUsage: PhysicalAttackWeaponUsage;
  readonly movement: PhysicalAttackMovementContext;
}

/** What the unit chose: one blow, or a punch with both arms. */
export type PhysicalAttackOrder = Omit<
  PhysicalAttackSelection,
  'declaredLimb'
> & { readonly declaredLimb?: PhysicalOrderLimb };

export function isInactivePhysicalAttackUnit(
  unit: PhysicalAttackUnit,
): boolean {
  return (
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.shutdown ||
    clearingTakesAttacks(unit) ||
    unit.cameOffHost === true ||
    !unit.pilotConscious
  );
}

export function physicalAttackEnemyUnits(
  state: IGameState,
  attacker: PhysicalAttackUnit,
): readonly PhysicalAttackUnit[] {
  return Object.values(state.units).filter((target) =>
    isEligiblePhysicalAttackTarget(attacker, target),
  );
}

/**
 * Whether a prone unit is refused this type before the rules are asked. A
 * punch is left to them: one at a vehicle in its own hex is legal.
 */
export function isPronePhysicalAttackBlocked(
  unit: PhysicalAttackUnit,
  attackType: PhysicalAttackType,
): boolean {
  return (
    (unit.prone ?? false) &&
    attackType !== 'punch' &&
    attackType !== 'thrash' &&
    attackType !== 'jump-jet-attack'
  );
}

export function selectPhysicalAttack(options: {
  readonly unit: PhysicalAttackUnit;
  readonly enemies: readonly PhysicalAttackUnit[];
  readonly botPlayer: IAIPlayer;
  readonly movementCapabilitiesByUnit?: ReadonlyMap<
    string,
    IMovementCapability
  >;
  /** This battle so far, for the weapons fired this turn. */
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  /** The only types the computer may choose; any when absent. */
  readonly attackTypes?: readonly PhysicalAttackType[];
  /** The weapons still to fire this turn, before the weapon phase. */
  readonly shootingStillAhead?: readonly IWeapon[];
  /** The number a selected attack needs to hit, null when it is refused. */
  readonly toHitFor?: (selection: PhysicalAttackOrder) => number | null;
}): PhysicalAttackOrder | undefined {
  const { toHitFor } = options;
  const componentDamage =
    options.unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE;
  // A Streak that found no lock still counts as fired (StreakHandler.java:181-185).
  const weaponUsage: PhysicalAttackWeaponUsage =
    resolveRuntimePhysicalWeaponUsage({
      unit: options.unit,
      unitId: options.unit.id,
      events: options.events,
      turn: options.turn,
    });
  const movement = physicalAttackMovementContext({
    unit: options.unit,
    movementCapabilitiesByUnit: options.movementCapabilitiesByUnit,
  });
  const declaration = options.botPlayer.playPhysicalAttackPhase(
    toAIUnitState(options.unit),
    options.enemies.map((enemy) => toAIUnitState(enemy)),
    {
      attackTypes: options.attackTypes ?? smallUnitMeleeTypes(options.unit),
      shootingStillAhead: options.shootingStillAhead,
      attackerTonnage: options.unit.tonnage ?? DEFAULT_TONNAGE,
      pilotingSkill: options.unit.piloting ?? DEFAULT_PILOTING,
      targetTonnages: new Map(
        options.enemies.map(({ id, tonnage }) => [
          id,
          tonnage ?? DEFAULT_TONNAGE,
        ]),
      ),
      attackerQuirks: options.unit.unitQuirks,
      weapons: carriedPhysicalWeapons(options.unit.criticalSlotManifest).map(
        ({ attackType }) => attackType,
      ),
      ...(toHitFor && {
        toHitFor: (targetId, { attackType, limb, twoHandedZweihander }) => {
          const target = options.enemies.find(({ id }) => id === targetId);
          if (!target) return null;
          return toHitFor({
            attackType,
            target,
            declaredLimb: limb,
            declaredTwoHandedZweihander: twoHandedZweihander === true,
            componentDamage,
            weaponUsage,
            movement,
          });
        },
      }),
    },
  );
  if (!declaration) return undefined;

  const target = options.enemies.find(
    (enemy) => enemy.id === declaration.payload.targetId,
  );
  if (!target) return undefined;

  return {
    attackType: declaration.payload.attackType,
    target,
    declaredLimb: declaration.payload.limb,
    declaredTwoHandedZweihander:
      declaration.payload.twoHandedZweihander === true,
    selectedINarcPod: declaration.payload.selectedINarcPod,
    blockerStepOutDecision: declaration.payload.blockerStepOutDecision,
    componentDamage,
    weaponUsage,
    movement,
  };
}

function isEligiblePhysicalAttackTarget(
  attacker: PhysicalAttackUnit,
  target: PhysicalAttackUnit,
): boolean {
  return (
    !target.destroyed &&
    !target.hasRetreated &&
    !target.hasEjected &&
    target.side !== attacker.side &&
    hexDistance(attacker.position, target.position) <= 1
  );
}

export function physicalAttackMovementContext(options: {
  readonly unit: PhysicalAttackUnit;
  readonly movementCapabilitiesByUnit?: ReadonlyMap<
    string,
    IMovementCapability
  >;
}): PhysicalAttackMovementContext {
  const { unit } = options;
  const hexesMoved = unit.hexesMovedThisTurn ?? 0;
  const baseMovementCapability = options.movementCapabilitiesByUnit?.get(
    unit.id,
  );
  const movementCapability = resolveRuntimeMovementCapability(
    unit,
    baseMovementCapability,
  );

  return {
    hexesMoved,
    attackerRanThisTurn: unit.movementThisTurn === MovementType.Run,
    attackerJumpedThisTurn: unit.movementThisTurn === MovementType.Jump,
    attackerJumpMP: movementCapability?.jumpMP,
    attackerJumpJetMP:
      movementCapability?.workingJumpJetMP ?? movementCapability?.jumpMP,
  };
}
