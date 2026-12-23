import type {
  IMovementCapability,
  IUnitGameState,
  MovementMotiveMode,
  MovementTravelMode,
  MovementUnitHeightProfile,
} from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { isTSMActive } from '@/types/validation/HeatManagement';
import { isGyroDestroyedForType } from '@/utils/gameplay/gyroRules';

import { hasWorkingMASC, hasWorkingSupercharger } from './movementBoosterState';
import {
  applyActiveMPBoosters,
  applyJumpJetCriticalDamage,
  applyPartialWingJumpBonus,
  withTripleStrengthMyomerWalkMP,
} from './movementCapability';
import {
  applyRuntimeCapabilityAdjustments,
  runtimeCapabilityHasChanges,
  type IRuntimeMovementCapabilityAdjustments,
} from './runtimeCapabilityAdjustments';
import {
  isRuntimeConversionInProgress,
  normalizedConversionMode,
  quadVeeRuntimeMovementHeatProfile,
} from './runtimeConversionMode';

function normalizedHeight(value: number | undefined): number | undefined {
  return value === undefined ? undefined : Math.max(0, Math.floor(value));
}

function conversionModeHeight(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile,
): number | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (!mode) return undefined;

  if (profile.kind === 'lam') {
    return mode === 'mek' ? normalizedHeight(profile.standingHeight) : 0;
  }

  if (profile.kind === 'quadvee') {
    return mode === 'vehicle' ? 0 : normalizedHeight(profile.standingHeight);
  }

  return undefined;
}

function quadVeeVehicleMovementMode(
  unit: IUnitGameState,
  capability: IMovementCapability,
): MovementMotiveMode {
  if (unit.conversionMode === 'wheeled') return 'wheeled';
  if (unit.conversionMode === 'tracked') return 'tracked';
  return capability.movementMode === 'wheeled' ? 'wheeled' : 'tracked';
}

function isAirborneAeroState(unit: IUnitGameState): boolean {
  if (unit.combatState?.kind !== 'aero') return false;
  return (
    unit.combatState.state.altitude > 0 ||
    unit.combatState.state.airborneState === 'airborne' ||
    unit.combatState.state.airborneState === 'taking-off'
  );
}

function isAltitudeTrackedAirborneState(unit: IUnitGameState): boolean {
  switch (unit.combatState?.kind) {
    case 'vehicle':
    case 'proto':
      return (unit.combatState.state.altitude ?? 0) > 0;
    case 'aero':
      return isAirborneAeroState(unit);
    default:
      return false;
  }
}

export interface IRuntimeMovementAltitudeControlContext {
  readonly altitudeControlRequired: true;
  readonly altitudeControlMode: 'vtol' | 'wige';
  readonly altitudeControlAltitude: number;
  readonly blockedReason: string;
}

function altitudePositiveVehicleMotionControlMode(
  unit: IUnitGameState,
): 'vtol' | 'wige' | undefined {
  if (unit.combatState?.kind !== 'vehicle') return undefined;
  if ((unit.combatState.state.altitude ?? 0) <= 0) return undefined;
  switch (unit.combatState.state.motionType) {
    case GroundMotionType.VTOL:
      return 'vtol';
    case GroundMotionType.WIGE:
      return 'wige';
    default:
      return undefined;
  }
}

function altitudePositiveProtoControlMode(
  unit: IUnitGameState,
): 'wige' | undefined {
  if (unit.combatState?.kind !== 'proto') return undefined;
  if (unit.combatState.state.chassisType !== ProtoChassis.GLIDER) {
    return undefined;
  }
  return (unit.combatState.state.altitude ?? 0) > 0 ? 'wige' : undefined;
}

function normalizedLamAirMekAltitude(unit: IUnitGameState): number {
  const altitude = unit.lamAirMekAltitude;
  return altitude === undefined || !Number.isFinite(altitude)
    ? 0
    : Math.max(0, Math.floor(altitude));
}

function isLamAirMekAltitudeState(unit: IUnitGameState): boolean {
  return (
    unit.conversionMode === 1 ||
    unit.conversionMode === 'airmek' ||
    unit.conversionMode === 'airmech'
  );
}

function altitudeControlBlockedReason(mode: 'vtol' | 'wige'): string {
  return mode === 'vtol'
    ? AIRBORNE_VTOL_GROUND_MOVEMENT_BLOCKED_REASON
    : AIRBORNE_WIGE_GROUND_MOVEMENT_BLOCKED_REASON;
}

export function runtimeMovementAltitudeControlContext(
  unit: IUnitGameState,
): IRuntimeMovementAltitudeControlContext | undefined {
  const vehicleState =
    unit.combatState?.kind === 'vehicle' ? unit.combatState.state : undefined;
  const vehicleMode = altitudePositiveVehicleMotionControlMode(unit);
  if (vehicleState && vehicleMode) {
    return {
      altitudeControlRequired: true,
      altitudeControlMode: vehicleMode,
      altitudeControlAltitude: vehicleState.altitude ?? 0,
      blockedReason: altitudeControlBlockedReason(vehicleMode),
    };
  }

  const protoState =
    unit.combatState?.kind === 'proto' ? unit.combatState.state : undefined;
  const protoMode = altitudePositiveProtoControlMode(unit);
  if (protoState && protoMode) {
    return {
      altitudeControlRequired: true,
      altitudeControlMode: protoMode,
      altitudeControlAltitude: protoState.altitude ?? 0,
      blockedReason: altitudeControlBlockedReason(protoMode),
    };
  }

  const lamAirMekAltitude = normalizedLamAirMekAltitude(unit);
  if (lamAirMekAltitude <= 0 || !isLamAirMekAltitudeState(unit)) {
    return undefined;
  }
  return {
    altitudeControlRequired: true,
    altitudeControlMode: 'wige',
    altitudeControlAltitude: lamAirMekAltitude,
    blockedReason: AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON,
  };
}

function airborneVtolOrWigeGroundMovementBlockedReason(
  movementMode: MovementTravelMode,
  unit: IUnitGameState,
): string | undefined {
  if (!isAltitudeTrackedAirborneState(unit)) return undefined;
  const altitudeContext = runtimeMovementAltitudeControlContext(unit);
  if (movementMode === 'vtol') {
    return AIRBORNE_VTOL_GROUND_MOVEMENT_BLOCKED_REASON;
  }
  if (altitudeContext?.altitudeControlMode === 'wige') {
    return movementMode === 'wige' ? undefined : altitudeContext.blockedReason;
  }
  if (altitudeContext) return altitudeContext.blockedReason;
  if (movementMode === 'wige') {
    return AIRBORNE_WIGE_GROUND_MOVEMENT_BLOCKED_REASON;
  }
  return undefined;
}

function isLamFighterMode(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile,
): boolean {
  return (
    profile.kind === 'lam' &&
    normalizedConversionMode(unit.conversionMode, profile) === 'fighter'
  );
}

function isLamAirMekMode(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile,
): boolean {
  return (
    profile.kind === 'lam' &&
    normalizedConversionMode(unit.conversionMode, profile) === 'airmek'
  );
}

export const AIRBORNE_LAM_FIGHTER_GROUND_MOVEMENT_BLOCKED_REASON =
  'Airborne LAM Fighter movement uses aerospace flight rules and is not available in the ground movement projection';

export const AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON =
  'Airborne LAM AirMek movement uses airborne WiGE rules and is not available in the ground movement projection';

export const AIRBORNE_VTOL_GROUND_MOVEMENT_BLOCKED_REASON =
  'Airborne VTOL movement uses altitude controls and is not available in the ground movement projection';

export const AIRBORNE_WIGE_GROUND_MOVEMENT_BLOCKED_REASON =
  'Airborne WiGE movement uses altitude controls and is not available in the ground movement projection';

export const DESTROYED_GYRO_NON_TRACKED_MOVEMENT_BLOCKED_REASON =
  'Destroyed gyro only permits tracked or wheeled movement';

interface IRuntimeMovementRuleOptions {
  readonly optionalRules?: readonly string[];
}

export function runtimeMovementProjectionBlockedReason(
  unit: IUnitGameState,
  capability: IMovementCapability,
  movementMode: MovementTravelMode,
  ruleOptions: IRuntimeMovementRuleOptions = {},
): string | undefined {
  const profile = capability.unitHeightProfile;
  if (profile && isLamFighterMode(unit, profile) && isAirborneAeroState(unit)) {
    return AIRBORNE_LAM_FIGHTER_GROUND_MOVEMENT_BLOCKED_REASON;
  }
  if (profile && isLamAirMekMode(unit, profile) && isAirborneAeroState(unit)) {
    return AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON;
  }
  if (
    profile &&
    isLamAirMekMode(unit, profile) &&
    normalizedLamAirMekAltitude(unit) > 0 &&
    movementMode !== 'wige'
  ) {
    return AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON;
  }
  const airborneVtolOrWigeReason =
    airborneVtolOrWigeGroundMovementBlockedReason(movementMode, unit);
  if (airborneVtolOrWigeReason) return airborneVtolOrWigeReason;
  if (
    !unit.prone &&
    unit.componentDamage &&
    isGyroDestroyedForType(unit.componentDamage, unit.gyroType, {
      optionalRules: ruleOptions.optionalRules,
    }) &&
    movementMode !== 'tracked' &&
    movementMode !== 'wheeled'
  ) {
    return DESTROYED_GYRO_NON_TRACKED_MOVEMENT_BLOCKED_REASON;
  }
  return undefined;
}

function conversionModeMovementMode(
  unit: IUnitGameState,
  capability: IMovementCapability,
  profile: MovementUnitHeightProfile,
): MovementMotiveMode | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (profile.kind === 'lam' && mode === 'airmek') {
    return 'wige';
  }
  if (
    profile.kind === 'lam' &&
    mode === 'fighter' &&
    !isAirborneAeroState(unit)
  ) {
    return 'wheeled';
  }
  if (profile.kind === 'quadvee' && mode === 'vehicle') {
    return quadVeeVehicleMovementMode(unit, capability);
  }
  if (
    profile.kind === 'quadvee' &&
    mode === 'mek' &&
    (capability.movementMode === 'tracked' ||
      capability.movementMode === 'wheeled')
  ) {
    return 'walk';
  }
  return undefined;
}

function conversionModeMovementPoints(
  unit: IUnitGameState,
  capability: IMovementCapability,
  profile: MovementUnitHeightProfile,
): Pick<IMovementCapability, 'walkMP' | 'runMP'> | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (profile.kind !== 'lam') return undefined;

  const thrust = Math.max(
    0,
    Math.floor(capability.conversionThrustMP ?? capability.jumpMP),
  );
  if (mode === 'airmek') {
    const walkMP = thrust * 3;
    return { walkMP, runMP: Math.ceil(walkMP * 1.5) };
  }

  if (mode === 'fighter') {
    if (isAirborneAeroState(unit)) {
      return { walkMP: thrust, runMP: Math.ceil(thrust * 1.5) };
    }
    const walkMP = Math.floor(thrust / 2);
    return { walkMP, runMP: walkMP };
  }

  return undefined;
}

function conversionModeJumpMP(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile,
): number | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (profile.kind === 'lam' && mode === 'fighter') return 0;
  // MegaMek 48fcb2f64 `QuadVee.getJumpMP` (QuadVee.java:266-273): no jumping
  // in vehicle mode or while `convertingNow`.
  return profile.kind === 'quadvee' &&
    (mode === 'vehicle' || isRuntimeConversionInProgress(unit))
    ? 0
    : undefined;
}

function conversionModeMovementHeatProfile(
  unit: IUnitGameState,
  capability: IMovementCapability,
  profile: MovementUnitHeightProfile,
): IMovementCapability['movementHeatProfile'] | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (profile.kind === 'lam' && mode === 'airmek') return 'airmek';
  return quadVeeRuntimeMovementHeatProfile(unit, capability, profile);
}

function infantryMountHeight(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile | undefined,
  fallbackHeight: number | undefined,
  runtimeHeight: number | undefined,
): number | undefined {
  if (
    unit.infantryMounted === undefined &&
    unit.infantryMountHeight === undefined
  ) {
    return undefined;
  }

  if (unit.infantryMounted === false) return 0;

  const mountedHeight =
    unit.infantryMountHeight ??
    runtimeHeight ??
    (profile?.kind === 'infantry_mount' ? profile.mountedHeight : undefined) ??
    fallbackHeight;
  return normalizedHeight(mountedHeight);
}

export function runtimeUnitHeightForMovement(
  unit: IUnitGameState,
  capability: IMovementCapability,
): number | undefined {
  const profile = capability.unitHeightProfile;
  const explicitRuntimeHeight = normalizedHeight(unit.unitHeight);
  const mountedHeight = infantryMountHeight(
    unit,
    profile,
    capability.unitHeight,
    explicitRuntimeHeight,
  );
  if (mountedHeight !== undefined) return mountedHeight;

  if (explicitRuntimeHeight !== undefined) return explicitRuntimeHeight;

  if (profile) {
    return conversionModeHeight(unit, profile);
  }

  return undefined;
}

export function resolveRuntimeMovementCapability(
  unit: IUnitGameState,
  capability: IMovementCapability | undefined,
): IMovementCapability | undefined {
  if (!capability) return undefined;

  const profile = capability.unitHeightProfile;
  const jetted = withWorkingJumpJets(unit, capability);
  const adjustments = runtimeMovementCapabilityAdjustments(
    unit,
    jetted,
    profile,
  );

  const adjusted = runtimeCapabilityHasChanges(jetted, adjustments)
    ? applyRuntimeCapabilityAdjustments(jetted, profile, adjustments)
    : jetted;
  // A converted QuadVee (QuadVee.java:301-308) or LAM moves by its other
  // mode's MP, which no equipment here raises.
  if (movesInOtherMode(unit, profile)) return adjusted;
  return withArmedBoosters(
    unit,
    withActiveTSM(unit, withPartialWing(unit, adjusted)),
  );
}

/**
 * The jump MP the unit's working jets give (Mek.java:2079-2085), recorded on
 * the capability so that resolving it again takes nothing more off. Some
 * catalog entries for a winged 'Mech already count the wing in their jump MP,
 * so with a wing the mounted jets cap it; an improved jet fills two slots.
 */
function withWorkingJumpJets(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const destroyed = unit.componentDamage?.jumpJetsDestroyed ?? 0;
  const winged = unit.partialWingJumpBonus !== undefined;
  if (
    capability.workingJumpJetMP !== undefined ||
    (!winged && destroyed <= 0)
  ) {
    return capability;
  }
  const mounted = winged ? mountedJumpJets(unit) : 0;
  const fromJets =
    mounted > 0
      ? { ...capability, jumpMP: Math.min(capability.jumpMP, mounted) }
      : capability;
  const working = applyJumpJetCriticalDamage(fromJets, destroyed);
  return { ...working, workingJumpJetMP: working.jumpMP };
}

function mountedJumpJets(unit: IUnitGameState): number {
  const slots = Object.values(unit.criticalSlotManifest ?? {})
    .flat()
    .filter((slot) => slot.componentType === 'jump_jet');
  const improved = slots.filter((slot) => /improved/i.test(slot.componentName));
  return Math.floor(slots.length - improved.length / 2);
}

/**
 * A partial wing lengthens a jump that working jets already give
 * (Mek.java:1854-1862); `partialWingJumpBonus` is what its slots still allow.
 */
function withPartialWing(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  return capability.partialWingJumpBonus === undefined
    ? applyPartialWingJumpBonus(capability, unit.partialWingJumpBonus)
    : capability;
}

function movesInOtherMode(
  unit: IUnitGameState,
  profile: MovementUnitHeightProfile | undefined,
): boolean {
  if (profile?.kind !== 'quadvee' && profile?.kind !== 'lam') return false;
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  return mode === 'vehicle' || mode === 'airmek' || mode === 'fighter';
}

/**
 * Standard Triple Strength Myomer walks 2 MP further at heat 9 or more
 * (industrial TSM never does). A biped or tripod needs every leg
 * (BipedMek.java:192-201, TripodMek.java:229-233) and no tracks; a quad may
 * lose one leg and gets nothing on tracks or wheels (QuadMek.java:201-215).
 * The heat MP penalty is taken off later, by whoever spends the MP. The bonus
 * is recorded on the capability so that resolving it again adds nothing.
 */
function withActiveTSM(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (
    unit.hasTSM !== true ||
    !isTSMActive(unit.heat) ||
    capability.tsmWalkBonus !== undefined ||
    capability.movementMode === 'tracked' ||
    (unit.isQuad === true && capability.movementMode === 'wheeled')
  ) {
    return capability;
  }
  const legs = unit.isQuad
    ? ['left_leg', 'right_leg', 'left_arm', 'right_arm']
    : ['left_leg', 'right_leg', 'center_leg'];
  const lost = legs.filter((leg) => unit.destroyedLocations?.includes(leg));
  if (lost.length > (unit.isQuad ? 1 : 0)) return capability;
  return withTripleStrengthMyomerWalkMP(capability);
}

/** Count an armed MASC or Supercharger. */
function withArmedBoosters(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  return applyActiveMPBoosters(
    capability,
    unit.activeMASC && hasWorkingMASC(unit),
    unit.activeSupercharger && hasWorkingSupercharger(unit),
  );
}

function runtimeMovementCapabilityAdjustments(
  unit: IUnitGameState,
  capability: IMovementCapability,
  profile: MovementUnitHeightProfile | undefined,
): IRuntimeMovementCapabilityAdjustments {
  return {
    runtimeHeight: runtimeUnitHeightForMovement(unit, capability),
    runtimeMovementMode: profile
      ? conversionModeMovementMode(unit, capability, profile)
      : undefined,
    runtimeMovementPoints: profile
      ? conversionModeMovementPoints(unit, capability, profile)
      : undefined,
    runtimeJumpMP: profile ? conversionModeJumpMP(unit, profile) : undefined,
    runtimeMovementHeatProfile: profile
      ? conversionModeMovementHeatProfile(unit, capability, profile)
      : undefined,
  };
}
