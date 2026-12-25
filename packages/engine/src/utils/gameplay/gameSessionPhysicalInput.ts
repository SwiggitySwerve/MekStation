import type {
  IGameSession,
  IHexGrid,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import type { IPhysicalAttackContext } from './gameSessionPhysicalHelpers';

import { chainWhipInputFields } from './chainWhipHold';
import { paysForSpotting } from './designatorMarkers';
import { calculateFiringArc } from './firingArc';
import { buildDefaultComponentDamageState } from './gameSessionAttackResolutionHelpers';
import { buildTargetGeometryFields } from './gameSessionPhysicalInputGeometry';
import {
  jumpJetAttackSelectedLegForLimb,
  legWeaponFiredThisTurn,
  terrainAtPosition,
  weaponsFiredFromArmForAttack,
} from './gameSessionPhysicalSupport';
import {
  resolveRuntimePhysicalWeaponUsage,
  type IRuntimePhysicalWeaponUsage,
} from './gameSessionPhysicalWeaponUsage';
import { coordToKey, hexDistance } from './hexMath';
import { hasNativeHitTable } from './nativeAttackHitEvents';
import {
  physicalAttackLimbsUsedThisTurn,
  physicalTargetObjectTypeForUnitType,
  thrashBlockingTerrainsForHexTerrain,
  type IPhysicalAttackInput,
  type PhysicalAttackType,
} from './physicalAttacks';
import { physicalAttackCircumstances } from './physicalAttacks/circumstances';
import { physicalAttackUnitHeight } from './physicalAttacks/elevation';
import { frontLegsFired } from './physicalAttacks/kickLeg';
import { physicalFlightFacts } from './physicalAttacks/targetFlight';
import { isLit } from './searchlights';
import { raisedShieldArms } from './shields';
import { unitMass } from './unitFall';
import { waterDepthAtPosition } from './waterDepth';

type UnitState = IGameSession['currentState']['units'][string];

export interface IBuildPhysicalAttackInputOptions {
  readonly session: IGameSession;
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackType: PhysicalAttackType;
  readonly context: IPhysicalAttackContext;
  readonly attackerState: UnitState;
  readonly targetState?: UnitState;
  readonly targetContext?: IPhysicalAttackContext;
  readonly limb?: IPhysicalAttackDeclaredPayload['limb'];
  readonly twoHandedZweihander?: boolean;
  readonly hitTableOverride?: IPhysicalAttackInput['hitTableOverride'];
  readonly grid?: IHexGrid;
  readonly deriveLimbsUsedFromEvents?: boolean;
  readonly deriveThrashBlockingTerrains?: boolean;
}

export function buildPhysicalAttackInput(
  options: IBuildPhysicalAttackInputOptions,
): IPhysicalAttackInput {
  const { attackType, attackerId, context, session, targetId } = options;
  const attackerUnit = session.units.find((unit) => unit.id === attackerId);
  const targetUnit = session.units.find((unit) => unit.id === targetId);
  const targetObjectType =
    context.targetObjectType ??
    physicalTargetObjectTypeForUnitType(options.targetState?.unitType);
  const geometry = buildTargetGeometryFields(options);
  const attackerWeaponUsage = resolveRuntimePhysicalWeaponUsage({
    unit: options.attackerState,
    unitId: attackerId,
    events: session.events,
    turn: session.currentState.turn,
    weaponLocationById: context.weaponLocationById,
  });

  return {
    attackerId,
    targetId,
    attackerTonnage: context.attackerTonnage,
    pilotingSkill: context.pilotingSkill,
    componentDamage:
      options.attackerState.componentDamage ??
      buildDefaultComponentDamageState(),
    attackType,
    arm: context.arm,
    twoHandedZweihander:
      options.twoHandedZweihander ?? context.twoHandedZweihander,
    hexesMoved: context.hexesMoved,
    hasTSM: context.hasTSM,
    hasIndustrialTSM: context.hasIndustrialTSM,
    targetObjectType,
    ...buildWaterFields(options),
    ...buildAttackerStateFields(options, attackerUnit, attackerWeaponUsage),
    ...buildTargetStateFields(options, targetUnit, targetObjectType),
    ...buildMovementFields(options),
    ...buildLimbStateFields(options),
    ...buildGrappleFields(options),
    ...buildTacOpsFields(options, attackerWeaponUsage),
    ...geometry,
    ...buildPilotEnvironmentFields(options),
    // A declared attack is checked against the slots even when there are none.
    attackerCriticalSlots: options.attackerState.criticalSlotManifest ?? {},
    hitTableOverride: options.hitTableOverride,
    ...physicalFlightFacts(
      options.attackerState,
      options.targetState,
      geometry.terrainContext,
    ),
  };
}

function buildWaterFields(
  options: IBuildPhysicalAttackInputOptions,
): Partial<IPhysicalAttackInput> {
  const { attackerState, context, grid, targetContext } = options;
  return {
    heat: attackerState.heat,
    isUnderwater:
      (context.isUnderwater ?? false) || (targetContext?.isUnderwater ?? false),
    attackerWaterDepth: resolveAttackerWaterDepth(context, grid, attackerState),
    targetWaterDepth:
      targetContext?.attackerWaterDepth ??
      (grid && options.targetState
        ? waterDepthAtPosition(grid, options.targetState.position)
        : undefined),
  };
}

function resolveAttackerWaterDepth(
  context: IPhysicalAttackContext,
  grid: IHexGrid | undefined,
  attackerState: UnitState,
): number | undefined {
  if (context.attackerWaterDepth !== undefined) {
    return context.attackerWaterDepth;
  }
  if (!grid) return undefined;
  return waterDepthAtPosition(grid, attackerState.position);
}

function buildAttackerStateFields(
  options: IBuildPhysicalAttackInputOptions,
  attackerUnit: IGameSession['units'][number] | undefined,
  attackerWeaponUsage: IRuntimePhysicalWeaponUsage,
): Partial<IPhysicalAttackInput> {
  const { attackerState, attackType, context } = options;
  return {
    weaponsFiredFromArm: weaponsFiredFromArmForAttack(
      attackerState,
      attackType,
      context,
      {
        limb: options.limb ?? context.limb,
        twoHandedZweihander:
          options.twoHandedZweihander ?? context.twoHandedZweihander,
        usage: attackerWeaponUsage,
      },
    ),
    attackerDestroyedLocations: attackerState.destroyedLocations,
    attackerUnitType:
      context.attackerUnitType ??
      attackerState.unitType ??
      attackerUnit?.unitType,
    attackerMovementMode:
      context.attackerMovementMode ?? attackerState.motionType,
    attackerConversionMode:
      context.attackerConversionMode ?? attackerState.conversionMode,
    attackerIsAirborneVTOLOrWiGE: context.attackerIsAirborneVTOLOrWiGE,
    attackerVehicleCrewStunned:
      attackerState.combatState?.kind === 'vehicle'
        ? attackerState.combatState.state.motive.crewStunnedPhases > 0
        : undefined,
    attackerIsQuad: attackerState.isQuad,
    attackerIsAirborne: attackerState.isAirborne,
    attackerArmsFlipped: attackerState.armsFlipped,
    attackerEvading: attackerState.isEvading,
    attackerSpotting: paysForSpotting(attackerState),
    attackerFiredThisTurn: attackerWeaponUsage.attackerFiredThisTurn,
    attackerLoadingOrUnloadingCargo: attackerState.isLoadingOrUnloadingCargo,
    attackerTargetedByDisplacementAttackerId:
      attackerState.targetedByDisplacementAttackerId,
    attackerProne: attackerState.prone,
    attackerHullDown: attackerState.hullDown,
    attackerStuck: attackerState.isStuck,
    attackerCarriedClub: attackerState.carriedClub,
    limbsInAttackerHex:
      options.session.currentState.limbsInHex?.[
        coordToKey(attackerState.position)
      ],
    attackerBoardId: attackerState.boardId,
    attackerOccupiedBuildingId: attackerState.occupiedBuildingId,
  };
}

function buildTargetStateFields(
  options: IBuildPhysicalAttackInputOptions,
  targetUnit: IGameSession['units'][number] | undefined,
  targetObjectType: IPhysicalAttackInput['targetObjectType'],
): Partial<IPhysicalAttackInput> {
  const { attackerId, attackerState, context, targetId, targetState } = options;
  return {
    targetUnitType:
      context.targetUnitType ?? targetState?.unitType ?? targetUnit?.unitType,
    targetIsTripod: targetState?.isTripod ?? targetUnit?.isTripod,
    attackerHeight: physicalAttackUnitHeight(options.attackerState),
    targetHeight: physicalAttackUnitHeight(options.targetState),
    targetIsQuad: targetState?.isQuad ?? targetUnit?.isQuad,
    targetHitArc: targetState
      ? calculateFiringArc(
          attackerState.position,
          targetState.position,
          targetState.facing,
        )
      : undefined,
    targetHasNativeHitTable: hasNativeHitTable(targetState),
    targetPilotingSkill: targetState?.piloting,
    targetMovementComplete: context.targetMovementComplete,
    ...physicalAttackCircumstances(attackerState, targetState),
    targetExists: targetState !== undefined || targetObjectType !== undefined,
    targetDestroyed: targetState?.destroyed,
    targetRetreated: targetState?.hasRetreated,
    targetEjected: targetState?.hasEjected,
    targetBoardId: targetState?.boardId,
    targetIsPassenger: targetState?.isPassenger,
    targetIsSwarming: targetState?.isSwarming,
    targetIsMakingDFA: targetState?.isMakingDFA,
    targetIsMakingDisplacementAttack: targetState?.isMakingDisplacementAttack,
    targetIsPushing: targetState?.isPushing,
    targetDisplacementAttackTargetId: targetState?.displacementAttackTargetId,
    targetedByDisplacementAttackerId:
      targetState?.targetedByDisplacementAttackerId,
    targetOccupiedBuildingId: targetState?.occupiedBuildingId,
    targetIsSelf: attackerId === targetId,
    targetIsFriendly: targetState
      ? attackerState.side === targetState.side
      : undefined,
    targetDistance: targetState
      ? hexDistance(attackerState.position, targetState.position)
      : undefined,
    // A tenth of it is what a charger takes (ChargeAttackAction.java:544-559).
    targetTonnage:
      context.targetTonnage ??
      (targetState && unitMass(targetState, options.session.units)),
    targetEvading: targetState?.isEvading,
    targetEvasionBonus: targetState?.evasionBonus,
  };
}

function buildMovementFields(
  options: IBuildPhysicalAttackInputOptions,
): Partial<IPhysicalAttackInput> {
  const { attackerId, attackerState, context, session } = options;
  return {
    retractableBladeExtended: context.retractableBladeExtended,
    attackerJumpMP: context.attackerJumpMP,
    attackerJumpedThisTurn:
      context.attackerJumpedThisTurn ??
      attackerState.movementThisTurn === MovementType.Jump,
    attackerUsedMechanicalJumpBooster:
      context.attackerUsedMechanicalJumpBooster ??
      attackerState.usedMechanicalJumpBoosterThisTurn,
    attackerRanThisTurn: session.currentState.sequencedTurns
      ? attackerState.movementThisTurn === MovementType.Run
      : context.attackerRanThisTurn,
    attackerMovedBackwardThisTurn:
      context.attackerMovedBackwardThisTurn ??
      attackerState.movedBackwardThisTurn,
    limbsUsedThisTurn: resolveLimbsUsedThisTurn(
      options,
      session.currentState.turn,
      attackerId,
    ),
  };
}

function resolveLimbsUsedThisTurn(
  options: IBuildPhysicalAttackInputOptions,
  turn: number,
  attackerId: string,
): IPhysicalAttackInput['limbsUsedThisTurn'] {
  if (options.deriveLimbsUsedFromEvents !== true) {
    return options.context.limbsUsedThisTurn;
  }
  return (
    options.context.limbsUsedThisTurn ??
    physicalAttackLimbsUsedThisTurn(options.session.events, turn, attackerId)
  );
}

function buildLimbStateFields(
  options: IBuildPhysicalAttackInputOptions,
): Partial<IPhysicalAttackInput> {
  const { attackerState, context } = options;
  return {
    limb: options.limb,
    lowerArmActuatorPresent: context.lowerArmActuatorPresent,
    handActuatorPresent: context.handActuatorPresent,
    upperLegActuatorPresent: context.upperLegActuatorPresent,
    footActuatorPresent: context.footActuatorPresent,
    leftLegHasTalons:
      context.leftLegHasTalons ?? attackerState.leftLegHasTalons,
    rightLegHasTalons:
      context.rightLegHasTalons ?? attackerState.rightLegHasTalons,
    leftArmHasTalons:
      context.leftArmHasTalons ?? attackerState.leftArmHasTalons,
    rightArmHasTalons:
      context.rightArmHasTalons ?? attackerState.rightArmHasTalons,
    leftFootActuatorPresent: context.leftFootActuatorPresent,
    rightFootActuatorPresent: context.rightFootActuatorPresent,
    leftArmFootActuatorPresent: context.leftArmFootActuatorPresent,
    rightArmFootActuatorPresent: context.rightArmFootActuatorPresent,
    raisedShieldArms: raisedShieldArms(attackerState),
    leftArmHasClaw: context.leftArmHasClaw ?? attackerState.leftArmHasClaw,
    rightArmHasClaw: context.rightArmHasClaw ?? attackerState.rightArmHasClaw,
    leftArmCarryingCargo:
      context.leftArmCarryingCargo ?? attackerState.leftArmCarryingCargo,
    rightArmCarryingCargo:
      context.rightArmCarryingCargo ?? attackerState.rightArmCarryingCargo,
  };
}

function buildGrappleFields(
  options: IBuildPhysicalAttackInputOptions,
): Partial<IPhysicalAttackInput> {
  const { attackerState, context, targetState } = options;
  return {
    grappleSide: context.grappleSide,
    attackerGrappledTargetId:
      context.attackerGrappledTargetId ?? attackerState.grappledUnitId,
    targetGrappledTargetId:
      context.targetGrappledTargetId ?? targetState?.grappledUnitId,
    attackerIsGrappleAttacker:
      context.attackerIsGrappleAttacker ?? attackerState.isGrappleAttacker,
    targetIsGrappleAttacker:
      context.targetIsGrappleAttacker ?? targetState?.isGrappleAttacker,
    attackerChainWhipGrappled:
      context.attackerChainWhipGrappled ?? attackerState.isChainWhipGrappled,
    ...chainWhipInputFields(attackerState, targetState),
    attackerWeightClass: context.attackerWeightClass,
    targetWeightClass: context.targetWeightClass,
    attackerAlreadyGrappled: context.attackerAlreadyGrappled,
  };
}

function buildTacOpsFields(
  options: IBuildPhysicalAttackInputOptions,
  attackerWeaponUsage: IRuntimePhysicalWeaponUsage,
): Partial<IPhysicalAttackInput> {
  const { attackerState, context, grid } = options;
  return {
    optionalRules:
      context.optionalRules ?? options.session.config.optionalRules,
    tacOpsTripAttackEnabled: context.tacOpsTripAttackEnabled,
    tacOpsGrapplingEnabled: context.tacOpsGrapplingEnabled,
    leftArmAesFunctional: context.leftArmAesFunctional,
    rightArmAesFunctional: context.rightArmAesFunctional,
    leftTripLimbUsable: context.leftTripLimbUsable,
    rightTripLimbUsable: context.rightTripLimbUsable,
    legAesFunctional: context.legAesFunctional,
    thrashBlockingTerrains: resolveThrashBlockingTerrains(options, grid),
    hasWorkingThrashArmOrLeg: context.hasWorkingThrashArmOrLeg,
    tacOpsJumpJetAttackEnabled: context.tacOpsJumpJetAttackEnabled,
    jumpJetAttackSelectedLeg: jumpJetAttackSelectedLegForLimb(
      options.limb,
      context,
    ),
    leftReadyJumpJetCount: context.leftReadyJumpJetCount,
    rightReadyJumpJetCount: context.rightReadyJumpJetCount,
    leftLegWet: context.leftLegWet,
    rightLegWet: context.rightLegWet,
    ...frontLegsFired(attackerWeaponUsage),
    leftLegWeaponFiredThisTurn: legWeaponFiredThisTurn(
      attackerState,
      context,
      'left',
      attackerWeaponUsage,
    ),
    rightLegWeaponFiredThisTurn: legWeaponFiredThisTurn(
      attackerState,
      context,
      'right',
      attackerWeaponUsage,
    ),
  };
}

function resolveThrashBlockingTerrains(
  options: IBuildPhysicalAttackInputOptions,
  grid: IHexGrid | undefined,
): IPhysicalAttackInput['thrashBlockingTerrains'] {
  if (options.deriveThrashBlockingTerrains !== true) {
    return options.context.thrashBlockingTerrains;
  }
  return (
    options.context.thrashBlockingTerrains ??
    thrashBlockingTerrainsForHexTerrain(
      terrainAtPosition(grid, options.attackerState.position),
    )
  );
}

function buildPilotEnvironmentFields(
  options: IBuildPhysicalAttackInputOptions,
): Partial<IPhysicalAttackInput> {
  const { attackerState, context, session } = options;
  return {
    pilotAbilities: context.pilotAbilities ?? attackerState.abilities,
    neuralInterfaceActive: attackerState.neuralInterfaceActive,
    unitQuirks: context.unitQuirks ?? attackerState.unitQuirks,
    designatedEnvironment:
      context.designatedEnvironment ?? attackerState.designatedEnvironment,
    environmentalLight:
      context.environmentalLight ??
      session.config.environmentalConditions?.light,
    targetIlluminated:
      context.targetIlluminated ??
      (options.targetState && isLit(options.targetState)),
    targetHeat: options.targetState?.heat,
    elevationDifference: context.elevationDifference,
    elevationContext: context.elevationContext,
  };
}
