import type {
  IMovementCapability,
  IUnitGameState,
  MovementMotiveMode,
  MovementTravelMode,
  MovementUnitHeightProfile,
} from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { isGyroDestroyedForType } from '@/utils/gameplay/gyroRules';

import { withAmmoDumpLimits } from '../gameState/ammoDump';
import { withShields } from '../shields';
import {
  isLamAirMekConversionMode,
  normalizeNonNegativeInteger,
} from './altitudeControlAccounting';
import { withPowerReverse } from './backwardMove';
import { withBattleMovement } from './conditionsMovement';
import { hasHipCrit } from './hipCrit';
import { withJamClearingLimits } from './jamClearingMove';
import { withPoorPerformance } from './poorPerformance';
import { hasQuadVeeWheels, spendsVehicleMP, withQuadVeeDrive } from './quadVee';
import {
  applyRuntimeCapabilityAdjustments,
  runtimeCapabilityHasChanges,
  type IRuntimeMovementCapabilityAdjustments,
} from './runtimeCapabilityAdjustments';
import {
  conversionModeJumpMP,
  movesInOtherMode,
  normalizedConversionMode,
  quadVeeRuntimeMovementHeatProfile,
} from './runtimeConversionMode';
import {
  withActiveTSM,
  withArmedBoosters,
  withPartialWing,
  withWorkingJumpJets,
} from './runtimeEquipment';
import { withInfantryAbilities } from './runtimeInfantryMP';
import { withLegDamage, withLegDamageRunLimits } from './runtimeLegDamage';
import { withImpPulse, withMotiveDamage } from './runtimeMotiveDamage';
import { withProtoMechDamage } from './runtimeProtoMech';
import { withSquadLanding } from './squadFlight';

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
  return capability.movementMode === 'wheeled' || hasQuadVeeWheels(unit)
    ? 'wheeled'
    : 'tracked';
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

interface IRuntimeMovementAltitudeControlContext {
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

  const lamAirMekAltitude = normalizeNonNegativeInteger(unit.lamAirMekAltitude);
  if (lamAirMekAltitude <= 0 || !isLamAirMekConversionMode(unit)) {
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
    normalizeNonNegativeInteger(unit.lamAirMekAltitude) > 0 &&
    movementMode !== 'wige'
  ) {
    return AIRBORNE_LAM_AIRMEK_GROUND_MOVEMENT_BLOCKED_REASON;
  }
  const airborneVtolOrWigeReason =
    airborneVtolOrWigeGroundMovementBlockedReason(movementMode, unit);
  if (airborneVtolOrWigeReason) return airborneVtolOrWigeReason;
  return destroyedGyroBlockedReason(
    unit,
    movementMode,
    ruleOptions.optionalRules,
  );
}

/** Why a standing unit's destroyed gyro holds it where it is, if it does. */
export function destroyedGyroBlockedReason(
  unit: Pick<IUnitGameState, 'prone' | 'componentDamage' | 'gyroType'>,
  movementMode: MovementTravelMode,
  optionalRules: readonly string[] | undefined,
): string | undefined {
  if (
    !unit.prone &&
    unit.componentDamage &&
    isGyroDestroyedForType(unit.componentDamage, unit.gyroType, {
      optionalRules,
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
    // Cruising and flanking above the ground. Walking and running on it, at a
    // third of the 'Mech's MP (LandAirMek.java:388-406), is not in the app.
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

function conversionModeMovementHeatProfile(
  unit: IUnitGameState,
  capability: IMovementCapability,
  profile: MovementUnitHeightProfile,
): IMovementCapability['movementHeatProfile'] | undefined {
  const mode = normalizedConversionMode(unit.conversionMode, profile);
  if (profile.kind === 'lam' && mode === 'airmek') return 'airmek';
  return quadVeeRuntimeMovementHeatProfile(unit, capability, profile);
}

export const TAXIING_AIRCRAFT_CANNOT_RUN_REASON =
  'An aircraft on the ground taxis: it cannot run';

export const LANDED_AIRCRAFT_CANNOT_EVADE_REASON =
  'An aircraft on the ground cannot evade';

/**
 * An aircraft on the ground, or a Land-Air 'Mech there in fighter mode, moves
 * at one speed and does not run (MegaMek 48fcb2f64 Aero.java:1656-1665,
 * LandAirMek.java:416-423). On the ground only a 'Mech or a vehicle may evade,
 * and a Land-Air 'Mech stays a 'Mech (MovementDisplay.java:4138).
 */
function withTaxiLimit(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const profile = capability.unitHeightProfile;
  const taxis =
    profile?.kind === 'lam'
      ? isLamFighterMode(unit, profile) && !isAirborneAeroState(unit)
      : unit.combatState?.kind === 'aero' && !isInFlight(unit);
  if (!taxis) return capability;
  return {
    ...capability,
    runBarred: capability.runBarred ?? TAXIING_AIRCRAFT_CANNOT_RUN_REASON,
    ...(profile?.kind === 'lam'
      ? {}
      : { evadeBarred: LANDED_AIRCRAFT_CANNOT_EVADE_REASON }),
  };
}

export const HIP_CRIT_CANNOT_EVADE_REASON =
  'A unit with a hip critical cannot evade';

/** A 'Mech with a hip critical may not evade (MoveStep.java:2249-2255). */
function withHipCritEvadeBar(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (capability.evadeBarred || !hasHipCrit(unit, capability)) {
    return capability;
  }
  return { ...capability, evadeBarred: HIP_CRIT_CANNOT_EVADE_REASON };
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
  const grounded = withSquadLanding(unit, capability);
  const placed = withBattleMovement(unit, grounded);
  if (placed !== grounded) {
    return resolveRuntimeMovementCapability(unit, placed);
  }

  const profile = grounded.unitHeightProfile;
  const otherMode = movesInOtherMode(unit, profile);
  const drives =
    profile?.kind === 'quadvee' && spendsVehicleMP(unit, otherMode);
  const converted = profile?.kind === 'quadvee' ? drives : otherMode;
  const driven = withProtoMechDamage(
    unit,
    withMotiveDamage(unit, withInfantryAbilities(unit, grounded)),
  );
  const jetted = withWorkingJumpJets(unit, driven);
  const damaged = withImpPulse(
    unit,
    drives
      ? withQuadVeeDrive(unit, jetted)
      : converted
        ? jetted
        : withLegDamage(unit, jetted),
  );
  const adjustments = runtimeMovementCapabilityAdjustments(
    unit,
    damaged,
    profile,
  );

  const adjusted = runtimeCapabilityHasChanges(damaged, adjustments)
    ? applyRuntimeCapabilityAdjustments(damaged, profile, adjustments)
    : damaged;
  // A converted QuadVee (QuadVee.java:301-308) or LAM moves by its other
  // mode's MP, which no equipment here raises. A LAM's comes from its thrust,
  // so leg damage does not count there.
  const limited = (after: typeof adjusted) =>
    withJamClearingLimits(
      unit,
      withPowerReverse(
        unit,
        withPoorPerformance(
          unit,
          withAmmoDumpLimits(
            unit,
            withHipCritEvadeBar(unit, withTaxiLimit(unit, after)),
          ),
        ),
      ),
    );
  if (converted) return limited(adjusted);
  return limited(
    withLegDamageRunLimits(
      unit,
      withArmedBoosters(
        unit,
        withActiveTSM(unit, withShields(unit, withPartialWing(unit, adjusted))),
      ),
    ),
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
