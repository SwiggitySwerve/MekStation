import { smallUnitMeleeTypes } from '@/engine/aiLegAttack';
import {
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
  type IPhysicalDominoStepOutDecisionPayload,
  MovementType,
} from '@/types/gameplay';
import { chainWhipInputFields } from '@/utils/gameplay/chainWhipHold';
import { resolveRuntimePhysicalWeaponUsage } from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  chooseBestPhysicalAttack,
  isTargetDirectlyAhead,
  physicalTargetObjectTypeForUnitType,
  thrashBlockingTerrainsForHexTerrain,
  type IPhysicalAttackInput,
  type PhysicalAttackINarcPodSelection,
  type PhysicalAttackLimb,
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { elevationDifferenceBetween } from '@/utils/gameplay/physicalAttacks/elevation';
import { physicalFlightFacts } from '@/utils/gameplay/physicalAttacks/targetFlight';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';
import { raisedShieldArms } from '@/utils/gameplay/shields';
import { itemAt } from '@/utils/indexed';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { SeededRandom } from '../../core/SeededRandom';

import {
  DEFAULT_COMPONENT_DAMAGE,
  DEFAULT_PILOTING,
  DEFAULT_TONNAGE,
} from '../SimulationRunnerConstants';
import { toAIUnitState } from '../SimulationRunnerSupport';
import {
  physicalDeclarationSelectedINarcPod,
  targetDirectlyBehindFeet,
  targetHasBrushOffINarcPods,
  targetIsSwarmingInfantryOnAttacker,
  terrainAtPosition,
} from './physicalAttackHelpers';

type PhysicalAttackUnit = IGameState['units'][string];
type PhysicalAttackComponentDamage = IPhysicalAttackInput['componentDamage'];

interface PhysicalAttackWeaponUsage {
  readonly attackerFiredThisTurn: boolean;
  readonly weaponsFiredFromLeftArm: readonly string[];
  readonly weaponsFiredFromRightArm: readonly string[];
  readonly weaponsFiredFromEitherArm: readonly string[];
  readonly weaponsFiredThisTurn: readonly string[];
  readonly leftLegWeaponFiredThisTurn: boolean;
  readonly rightLegWeaponFiredThisTurn: boolean;
}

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
    unit.clearingJams === true ||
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
  readonly botPlayer?: IAIPlayer;
  readonly random: SeededRandom;
  readonly grid?: IHexGrid;
  readonly movementCapabilitiesByUnit?: ReadonlyMap<
    string,
    IMovementCapability
  >;
  readonly optionalRules?: readonly string[];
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

  if (options.botPlayer) {
    return botPhysicalAttackSelection({
      ...options,
      botPlayer: options.botPlayer,
      componentDamage,
      movement,
      weaponUsage,
    });
  }
  return automaticPhysicalAttackSelection({
    ...options,
    componentDamage,
    movement,
    weaponUsage,
  });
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

function botPhysicalAttackSelection(options: {
  readonly unit: PhysicalAttackUnit;
  readonly enemies: readonly PhysicalAttackUnit[];
  readonly botPlayer: IAIPlayer;
  readonly componentDamage: PhysicalAttackComponentDamage;
  readonly weaponUsage: PhysicalAttackWeaponUsage;
  readonly movement: PhysicalAttackMovementContext;
  readonly attackTypes?: readonly PhysicalAttackType[];
  readonly shootingStillAhead?: readonly IWeapon[];
  readonly toHitFor?: (selection: PhysicalAttackOrder) => number | null;
}): PhysicalAttackOrder | undefined {
  const { componentDamage, movement, toHitFor, weaponUsage } = options;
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
    selectedINarcPod: physicalDeclarationSelectedINarcPod(declaration.payload),
    blockerStepOutDecision: declaration.payload.blockerStepOutDecision,
    componentDamage,
    weaponUsage,
    movement,
  };
}

function automaticPhysicalAttackSelection(options: {
  readonly unit: PhysicalAttackUnit;
  readonly enemies: readonly PhysicalAttackUnit[];
  readonly random: SeededRandom;
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly componentDamage: PhysicalAttackComponentDamage;
  readonly weaponUsage: PhysicalAttackWeaponUsage;
  readonly movement: PhysicalAttackMovementContext;
  readonly toHitFor?: (selection: PhysicalAttackOrder) => number | null;
}): PhysicalAttackOrder | undefined {
  const target = itemAt(
    options.enemies,
    options.random.nextInt(options.enemies.length),
  );
  const elevationDifference = elevationDifferenceBetween(
    options.grid,
    options.unit,
    target,
  );
  const circumstances = physicalAttackCircumstances(options.unit, target);
  const attackType = chooseBestPhysicalAttack(
    options.unit.tonnage ?? DEFAULT_TONNAGE,
    options.unit.piloting ?? DEFAULT_PILOTING,
    options.componentDamage,
    {
      attackerProne: options.unit.prone ?? false,
      attackerStuck: options.unit.isStuck ?? false,
      attackerUnitType: options.unit.unitType,
      attackerCriticalSlots: options.unit.criticalSlotManifest,
      targetArcFromTorso: circumstances.targetArcFromTorso,
      targetArcFromFeet: circumstances.targetArcFromFeet,
      muleKick: circumstances.muleKick,
      attackerIsTripod: circumstances.attackerIsTripod,
      targetProne: circumstances.targetProne,
      weaponsFiredFromLeftArm: options.weaponUsage.weaponsFiredFromLeftArm,
      weaponsFiredFromRightArm: options.weaponUsage.weaponsFiredFromRightArm,
      heat: options.unit.heat,
      hasTSM: options.unit.hasTSM ?? false,
      hasIndustrialTSM: options.unit.hasIndustrialTSM,
      attackerIsQuad: options.unit.isQuad,
      leftLegHasTalons: options.unit.leftLegHasTalons,
      rightLegHasTalons: options.unit.rightLegHasTalons,
      leftArmHasTalons: options.unit.leftArmHasTalons,
      rightArmHasTalons: options.unit.rightArmHasTalons,
      raisedShieldArms: raisedShieldArms(options.unit),
      leftArmHasClaw: options.unit.leftArmHasClaw,
      rightArmHasClaw: options.unit.rightArmHasClaw,
      leftArmCarryingCargo: options.unit.leftArmCarryingCargo,
      rightArmCarryingCargo: options.unit.rightArmCarryingCargo,
      canReachForCharge:
        options.movement.attackerRanThisTurn && options.movement.hexesMoved > 1,
      hexesMoved: options.movement.hexesMoved,
      attackerMovedBackwardThisTurn: options.unit.movedBackwardThisTurn,
      attackerUsedMechanicalJumpBooster:
        options.unit.usedMechanicalJumpBoosterThisTurn,
      isJumping: options.movement.attackerJumpedThisTurn,
      pilotAbilities: options.unit.abilities,
      unitQuirks: options.unit.unitQuirks,
      attackerEvading: options.unit.isEvading,
      attackerLoadingOrUnloadingCargo: options.unit.isLoadingOrUnloadingCargo,
      attackerId: options.unit.id,
      targetId: target.id,
      attackerTargetedByDisplacementAttackerId:
        options.unit.targetedByDisplacementAttackerId,
      attackerBoardId: options.unit.boardId,
      targetBoardId: target.boardId,
      targetIsMakingDisplacementAttack: target.isMakingDisplacementAttack,
      targetIsPushing: target.isPushing,
      targetDisplacementAttackTargetId: target.displacementAttackTargetId,
      targetedByDisplacementAttackerId: target.targetedByDisplacementAttackerId,
      elevationDifference,
      targetUnitType: target.unitType,
      targetTonnage: target.tonnage ?? DEFAULT_TONNAGE,
      targetDistance: hexDistance(options.unit.position, target.position),
      targetIsSwarming: target.isSwarming,
      targetIsSwarmingInfantryOnAttacker: targetIsSwarmingInfantryOnAttacker(
        options.unit.id,
        target,
      ),
      targetIsINarcPod: targetHasBrushOffINarcPods(target),
      targetObjectType: physicalTargetObjectTypeForUnitType(target.unitType),
      weaponsFiredThisTurn: options.weaponUsage.weaponsFiredThisTurn,
      optionalRules: options.optionalRules,
      tacOpsGrapplingEnabled:
        options.optionalRules?.includes('tacops_grappling'),
      attackerGrappledTargetId: options.unit.grappledUnitId,
      targetGrappledTargetId: target.grappledUnitId,
      attackerIsGrappleAttacker: options.unit.isGrappleAttacker,
      targetIsGrappleAttacker: target.isGrappleAttacker,
      attackerChainWhipGrappled: options.unit.isChainWhipGrappled,
      ...chainWhipInputFields(options.unit, target),
      tacOpsJumpJetAttackEnabled: options.optionalRules?.includes(
        'tacops_jump_jet_attack',
      ),
      jumpJetAttackSelectedLeg: 'right',
      rightReadyJumpJetCount: options.movement.attackerJumpJetMP,
      leftLegWeaponFiredThisTurn:
        options.weaponUsage.leftLegWeaponFiredThisTurn,
      rightLegWeaponFiredThisTurn:
        options.weaponUsage.rightLegWeaponFiredThisTurn,
      standingAttackerHeightAboveTargetHeight:
        elevationDifference === undefined ? undefined : 1 - elevationDifference,
      proneTargetElevationInRange:
        elevationDifference === undefined
          ? undefined
          : elevationDifference === 0,
      targetDirectlyAheadOfFeet: isTargetDirectlyAhead(
        options.unit.position,
        options.unit.facing,
        target.position,
      ),
      targetDirectlyBehindFeet: targetDirectlyBehindFeet(options.unit, target),
      thrashBlockingTerrains: thrashBlockingTerrainsForHexTerrain(
        terrainAtPosition(options.grid, options.unit.position),
      ),
      targetIsAirborne: circumstances.targetIsAirborne,
      attackerJumpMP: options.movement.attackerJumpMP,
      flightFacts: physicalFlightFacts(
        options.unit,
        target,
        options.grid &&
          buildPhysicalTerrainContext(options.unit, target, options.grid),
      ),
    },
  );
  if (!attackType) return undefined;

  const armFired = {
    leftArm: options.weaponUsage.weaponsFiredFromLeftArm.length > 0,
    rightArm: options.weaponUsage.weaponsFiredFromRightArm.length > 0,
  };
  const selection: PhysicalAttackSelection = {
    attackType,
    target,
    // A weapon swings from an arm that has not fired.
    declaredLimb: carriedPhysicalWeapons(
      options.unit.criticalSlotManifest,
    ).find(
      (weapon) =>
        weapon.attackType === attackType &&
        !weapon.damaged &&
        !armFired[weapon.limb as 'leftArm' | 'rightArm'],
    )?.limb,
    declaredTwoHandedZweihander: false,
    componentDamage: options.componentDamage,
    weaponUsage: options.weaponUsage,
    movement: options.movement,
  };
  // A punch the right arm cannot throw at this target goes with the left.
  return attackType === 'punch' && options.toHitFor?.(selection) === null
    ? { ...selection, declaredLimb: 'leftArm' }
    : selection;
}
