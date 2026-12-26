import type {
  IAttackerState,
  ISecondaryTarget,
  ITargetState,
  IUnitGameState,
} from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';
import type { IRecordedFiringFacts } from '@/utils/gameplay/recordedFiringFacts';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { processorAims } from '../aimedShots';
import { isApolloGuided } from '../apolloGuidance';
import { armDamageByWeapon } from '../armDamage';
import { firesArmorPiercing } from '../armorPiercing';
import { chainWhipPartnerId } from '../chainWhipHold';
import { deriveTargetIsAirborne } from '../combatAirborne';
import { isRepresentedTargetImmobile } from '../combatImmobility';
import {
  gunnerHits,
  hasDualCockpitGunner,
  hasDualCockpitPilot,
} from '../crewSeats';
import { impToHitModifiers } from '../damage/improvedMagneticPulse';
import { paysForSpotting } from '../designatorMarkers';
import { isStealthArmorActive } from '../electronicWarfare/fromUnits';
import { empToHitModifiers } from '../empInterference';
import { squadAltitude } from '../movement/squadFlight';
import { firesPrecision } from '../precisionRounds';
import { proneFireModifier } from '../proneFire';
import { protoArmCriticalsByWeapon } from '../protomech/weaponMounts';
import { unitSensorHits } from '../sensorDamage';
import { shieldToHitByWeapon } from '../shields';
import { unitAbilityIds } from '../spaModifiers/canonicalize';
import { shockToHitModifiers } from '../tasers';
import {
  deriveVehicleToHitContext,
  type VehicleWeaponToHitContext,
} from '../vehicleToHitContext';
import { rangedCrewHitModifiers } from './damageModifiers';
import { isLargeTarget } from './largeTarget';

interface IWeaponToHitDescriptor extends VehicleWeaponToHitContext {
  readonly id: string;
  readonly name: string;
  readonly category?: string;
  readonly location?: string;
  readonly mode?: WeaponFireMode;
  readonly aimedLocation?: AimedLocation;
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

/** Keep crew injuries before any modifiers calculated for this particular
 * shot. Forecasts and decisions must retain both, in recorded order.
 */
export function combineAttackModifiers(
  base: IAttackerState['damageModifiers'],
  context: IAttackerState['damageModifiers'],
): IAttackerState['damageModifiers'] {
  return context.length === 0 ? base : [...base, ...context];
}

/** The to-hit penalty a platoon's recorded line lists for its prosthetics. */
function prostheticPenalty(
  unit: Pick<IUnitGameState, 'smallUnitWeaponsById'>,
): Pick<IAttackerState, 'prostheticToHit'> {
  const line = Object.values(unit.smallUnitWeaponsById ?? {}).find(
    ({ prostheticToHit }) => prostheticToHit,
  );
  return line ? { prostheticToHit: line.prostheticToHit } : {};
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
    ...(unit.combatState?.kind === 'platoon' &&
      unit.combatState.state.pheromoneImpaired && {
        pheromoneImpaired: true,
      }),
    ...deriveVehicleToHitContext(
      unit,
      calledShotOptions.volley ?? (weapon ? [weapon] : []),
      calledShotOptions.firingFacts?.turretPivotedThisTurn,
    ),
    movementType: unit.movementThisTurn,
    ...(unit.skiddedThisTurn ? { skiddedThisTurn: true } : {}),
    ...(chainWhipPartnerId(unit) !== undefined && { chainWhipGripped: true }),
    isAirborne: unit.combatState
      ? deriveTargetIsAirborne(unit, calledShotOptions.terrainFeatures)
      : unit.isAirborne,
    outOfControl:
      unit.combatState?.kind === 'aero'
        ? unit.combatState.state.outOfControl
        : undefined,
    ...(unit.combatState?.kind === 'aero' && {
      aircraftHits: {
        sensor: unit.combatState.state.sensorHits ?? 0,
        fcs: unit.combatState.state.fcsHits ?? 0,
      },
    }),
    heat: unit.heat,
    damageModifiers: [
      ...rangedCrewHitModifiers(unit),
      ...impToHitModifiers(unit),
      ...empToHitModifiers(unit),
      ...shockToHitModifiers(unit),
    ],
    // CAMPAIGN-HOUSE-RULES.md:21 is a BattleMech ranged-only default.
    // MegaMek 48fcb2f64 ComputeAttackerToHitMods.java:423-451 treats crew roles separately.
    pilotWounds:
      !unit.combatState && isBattleMechLikeUnitType(unit.unitType)
        ? gunnerHits(unit)
        : undefined,
    ...(hasDualCockpitGunner(unit) && { dualCockpitGunner: true }),
    sensorHits: unitSensorHits(unit),
    cockpitType: unit.cockpitType,
    hasIndustrialStructure: unit.hasIndustrialStructure,
    armDamageByWeapon: armDamageByWeapon(unit, weapon),
    ...(unit.combatState?.kind === 'proto' && {
      protoArmCriticalsByWeapon: protoArmCriticalsByWeapon(unit, weapon),
    }),
    shieldToHitByWeapon: shieldToHitByWeapon(unit, weapon),
    targetingComputer:
      unit.targetingComputerEquipment === true ||
      (calledShotOptions.calledShot === true &&
        processorAims(unitAbilityIds(unit), unit.neuralInterfaceActive)),
    prone: unit.prone ?? false,
    ...(unit.prone && { proneModifier: proneFireModifier(unit) }),
    isSpotting: paysForSpotting(unit, weapon ? [weapon] : []),
    abilities: unit.abilities,
    neuralInterfaceActive: unit.neuralInterfaceActive,
    weaponType: weapon?.name ?? weapon?.id,
    ...(isApolloGuided(unit, weapon?.id) && { apolloGuided: true }),
    ...(weapon?.mode === 'Pulse' && { riscPulseShot: true }),
    ...(weapon?.mode === 'Cluster' && { firesClusterRound: true }),
    ...(weapon?.aimedLocation && { aimedLocation: weapon.aimedLocation }),
    // The round of the bin this weapon would draw from now.
    ...(weapon &&
      firesArmorPiercing(usableAmmo(unit), weapon) && {
        firesArmorPiercingRound: true,
      }),
    ...(weapon &&
      firesPrecision(usableAmmo(unit), weapon) && {
        firesPrecisionRound: true,
      }),
    ...prostheticPenalty(unit),
    ...(calledShotOptions.firingFacts?.infantrySecondary && {
      infantrySecondary: calledShotOptions.firingFacts.infantrySecondary,
    }),
    weaponCategory: weapon?.category,
    designatedWeaponType: unit.designatedWeaponType,
    ...(unit.designatedClusterWeaponType !== undefined && {
      designatedClusterWeaponType: unit.designatedClusterWeaponType,
    }),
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
    ...(unit.variableRangeMode && {
      variableRangeMode: unit.variableRangeMode,
    }),
    weaponQuirks: unit.weaponQuirks,
  };
}

/**
 * The motion type the target movement modifier reads. A squad or platoon with
 * a recorded altitude is a VTOL one: it counts as airborne once it moves,
 * landed or not (MegaMek 48fcb2f64, Compute.java:3049-3054).
 */
function targetMotionType(unit: IUnitGameState): ITargetState['motionType'] {
  if (unit.combatState?.kind === 'vehicle')
    return unit.combatState.state.motionType;
  return squadAltitude(unit) === undefined
    ? unit.motionType
    : GroundMotionType.VTOL;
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
    motionType: targetMotionType(unit),
    movementType: unit.movementThisTurn,
    isAirborne: deriveTargetIsAirborne(unit, airborneContext.terrainFeatures),
    ...(hasDualCockpitPilot(unit) && { dualCockpitPilot: true }),
    hexesMoved: unit.hexesMovedThisTurn,
    prone: unit.prone ?? false,
    // Audit B-1 (W1.1): MegaMek's Targetable immobile contract covers
    // shutdown units AND unconscious crews. Route through the centralized
    // isRepresentedTargetImmobile helper (instead of `unit.shutdown` alone)
    // so the engine commit path and the combat projection agree.
    immobile: isRepresentedTargetImmobile(unit),
    ...(chainWhipPartnerId(unit) !== undefined && { chainWhipGripped: true }),
    partialCover,
    hullDown: unit.hullDown ?? false,
    ...(unit.isStuck && { stuck: true }),
    ...(isStealthArmorActive(unit) && { stealthArmorActive: true }),
    ...(isLargeTarget(unit) && { largeTarget: true }),
    ...(unit.combatState?.kind === 'squad' && {
      squadConcealment: {
        stealthKind: unit.combatState.state.stealthKind,
        hasCamoSystem: unit.combatState.state.hasCamoSystem === true,
      },
    }),
    unitQuirks: unit.unitQuirks,
    weaponQuirks: unit.weaponQuirks,
    abilities: unit.abilities,
    ...(unit.combatState?.kind === 'platoon' &&
      unit.combatState.state.legMasc && { legMasc: true }),
    ...(unit.combatState?.kind === 'platoon' &&
      unit.combatState.state.mountSizeToHit && {
        mountSizeToHit: unit.combatState.state.mountSizeToHit,
      }),
    isDodging: unit.isDodging,
    isEvading: unit.isEvading,
    evasionBonus: unit.evasionBonus,
    sprintedThisTurn: unit.sprintedThisTurn,
    ...(unit.skiddedThisTurn ? { skiddedThisTurn: true } : {}),
    terrainFeatures,
  };
}
