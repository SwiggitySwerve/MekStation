import type {
  IActuatorDamage,
  IAttackerState,
  IComponentDamageState,
  ISecondaryTarget,
  ITargetState,
  IUnitGameState,
} from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';
import type { IRecordedFiringFacts } from '@/utils/gameplay/recordedFiringFacts';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { deriveTargetIsAirborne } from '../combatAirborne';
import { isRepresentedTargetImmobile } from '../combatImmobility';
import { isStealthArmorActive } from '../electronicWarfare/fromUnits';
import {
  effectiveSensorHits,
  isProtoMechSensorUnit,
} from '../protomech/sensorRestrictions';
import { hasSPA, unitAbilityIds } from '../spaModifiers/canonicalize';
import {
  deriveVehicleToHitContext,
  type VehicleWeaponToHitContext,
} from '../vehicleToHitContext';
import { rangedCrewHitModifiers } from './damageModifiers';

interface IWeaponToHitDescriptor extends VehicleWeaponToHitContext {
  readonly id: string;
  readonly name: string;
  readonly category?: string;
}

/**
 * Audit B-5 (W1.2): the called-shot inputs were three adjacent positional
 * booleans, which let `declareAttack` pass `targetPartialCover` into the
 * `applyLocalCalledShotAbilityReduction` slot unnoticed (the call still
 * type-checked). A named options object makes that bug class impossible.
 */
export interface ICalledShotHydrationOptions {
  readonly firingFacts?: IRecordedFiringFacts;
  /** Keep mixed mount contexts together when computing a volley-wide result. */
  readonly volley?: readonly VehicleWeaponToHitContext[];
  /** Relative elevation is measured against the attacker's own building or bridge. */
  readonly terrainFeatures?: readonly ITerrainFeature[];
  /** True when any weapon in the declared volley elected a called shot. */
  readonly calledShot?: boolean;
  /** True when the called shot is spotted by a teammate (+0 variant). */
  readonly teammateCalledShot?: boolean;
  /**
   * Whether the local Marksman/Sharpshooter called-shot reduction applies.
   * Defaults to true (interactive/local-campaign paths); the source-backed
   * simulation runner opts out explicitly because TacOps called shots carry
   * the full +3 without the local helper SPA.
   */
  readonly applyLocalCalledShotAbilityReduction?: boolean;
}

function hasRepresentedTripleCoreProcessorAimedShotCapability(
  unit: IUnitGameState,
  calledShot: boolean | undefined,
): boolean {
  if (calledShot !== true) return false;
  if (unit.neuralInterfaceActive === false) return false;

  const abilities = unitAbilityIds(unit);
  return (
    hasSPA(abilities, 'triple_core_processor') &&
    (hasSPA(abilities, 'vdni') || hasSPA(abilities, 'bvdni'))
  );
}

export function buildWeaponAttackActuatorDamage(
  componentDamage: IComponentDamageState | undefined,
): IActuatorDamage | undefined {
  const actuators = componentDamage?.actuators;
  if (!actuators) return undefined;

  const actuatorDamage: IActuatorDamage = {
    shoulderDestroyed: actuators[ActuatorType.SHOULDER] ?? false,
    upperArmDestroyed: actuators[ActuatorType.UPPER_ARM] ?? false,
    lowerArmDestroyed: actuators[ActuatorType.LOWER_ARM] ?? false,
  };

  return actuatorDamage.shoulderDestroyed ||
    actuatorDamage.upperArmDestroyed ||
    actuatorDamage.lowerArmDestroyed
    ? actuatorDamage
    : undefined;
}

/** Keep crew injuries before any modifiers calculated for this particular
 * shot. Forecasts and decisions must retain both, in recorded order.
 * @spec openspec/specs/to-hit-resolution/spec.md
 */
export function combineAttackModifiers(
  base: IAttackerState['damageModifiers'],
  context: IAttackerState['damageModifiers'],
): IAttackerState['damageModifiers'] {
  return context.length === 0 ? base : [...base, ...context];
}

export function buildWeaponAttackAttackerToHitState(
  unit: IUnitGameState,
  gunnery: number,
  weapon?: IWeaponToHitDescriptor,
  targetId?: string,
  secondaryTarget?: ISecondaryTarget,
  calledShotOptions: ICalledShotHydrationOptions = {},
): IAttackerState {
  return {
    gunnery,
    unitType: unit.unitType,
    combatStateKind: unit.combatState?.kind,
    ...deriveVehicleToHitContext(
      unit,
      calledShotOptions.volley ?? (weapon ? [weapon] : []),
      calledShotOptions.firingFacts?.turretPivotedThisTurn,
    ),
    movementType: unit.movementThisTurn,
    isAirborne: unit.combatState
      ? deriveTargetIsAirborne(unit, calledShotOptions.terrainFeatures)
      : unit.isAirborne,
    heat: unit.heat,
    damageModifiers: rangedCrewHitModifiers(unit),
    // CAMPAIGN-HOUSE-RULES.md:21 is a BattleMech ranged-only default.
    // MegaMek 48fcb2f64 ComputeAttackerToHitMods.java:423-451 treats crew roles separately.
    pilotWounds:
      !unit.combatState && isBattleMechLikeUnitType(unit.unitType)
        ? unit.pilotWounds
        : undefined,
    // ProtoMech head sensors: destroyed Head counts as 2, capped at 2.
    sensorHits: isProtoMechSensorUnit(unit)
      ? effectiveSensorHits(unit)
      : unit.componentDamage?.sensorHits,
    actuatorDamage: buildWeaponAttackActuatorDamage(unit.componentDamage),
    targetingComputer:
      unit.targetingComputerEquipment === true ||
      hasRepresentedTripleCoreProcessorAimedShotCapability(
        unit,
        calledShotOptions.calledShot,
      ),
    prone: unit.prone ?? false,
    isSpotting: unit.isSpotting,
    abilities: unit.abilities,
    neuralInterfaceActive: unit.neuralInterfaceActive,
    weaponType: weapon?.name ?? weapon?.id,
    ...(calledShotOptions.firingFacts?.infantrySecondary && {
      infantrySecondary: calledShotOptions.firingFacts.infantrySecondary,
    }),
    weaponCategory: weapon?.category,
    designatedWeaponType: unit.designatedWeaponType,
    designatedWeaponCategory: unit.designatedWeaponCategory,
    targetId,
    secondaryTarget,
    calledShot: calledShotOptions.calledShot,
    teammateCalledShot: calledShotOptions.teammateCalledShot,
    applyLocalCalledShotAbilityReduction:
      calledShotOptions.applyLocalCalledShotAbilityReduction ?? true,
    designatedTargetId: unit.designatedTargetId,
    designatedRangeBracket: unit.designatedRangeBracket,
    designatedEnvironment: unit.designatedEnvironment,
    unitQuirks: unit.unitQuirks,
    weaponQuirks: unit.weaponQuirks,
  };
}

export function buildWeaponAttackTargetToHitState(
  unit: IUnitGameState,
  partialCover: boolean,
  terrainFeatures: readonly ITerrainFeature[] = [],
  airborneContext: { readonly terrainFeatures: readonly ITerrainFeature[] } = {
    terrainFeatures,
  },
): ITargetState {
  return {
    unitType: unit.unitType,
    combatStateKind: unit.combatState?.kind,
    motionType:
      unit.combatState?.kind === 'vehicle'
        ? unit.combatState.state.motionType
        : unit.motionType,
    movementType: unit.movementThisTurn,
    isAirborne: deriveTargetIsAirborne(unit, airborneContext.terrainFeatures),
    hexesMoved: unit.hexesMovedThisTurn,
    prone: unit.prone ?? false,
    // Audit B-1 (W1.1): MegaMek's Targetable immobile contract covers
    // shutdown units AND unconscious crews. Route through the centralized
    // isRepresentedTargetImmobile helper (instead of `unit.shutdown` alone)
    // so the engine commit path and the combat projection agree.
    immobile: isRepresentedTargetImmobile(unit),
    partialCover,
    hullDown: unit.hullDown ?? false,
    ...(isStealthArmorActive(unit) && { stealthArmorActive: true }),
    unitQuirks: unit.unitQuirks,
    weaponQuirks: unit.weaponQuirks,
    abilities: unit.abilities,
    isDodging: unit.isDodging,
    isEvading: unit.isEvading,
    evasionBonus: unit.evasionBonus,
    sprintedThisTurn: unit.sprintedThisTurn,
    terrainFeatures,
  };
}
