/**
 * Whether a 'Mech has a hip critical. A leaf module: the movement capability
 * reads it as well as the piloting rolls.
 */
import type {
  IComponentDamageState,
  MovementMekLegProfile,
  MovementMotiveMode,
  MovementStandUpLegProfile,
  MovementUnitHeightProfile,
} from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  isBattleMechLikeUnitType,
  isQuadMekStandUpUnitType,
  isQuadVeeUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

import { isLegLost } from '../legDamage';
import { legLocations } from '../legLocations';
import {
  isExplicitQuadVeeVehicleMode,
  isRuntimeConversionInProgress,
} from './runtimeConversionMode';

/** The unit facts the check reads. */
export type IHipCritUnit = Parameters<typeof isLegLost>[0] &
  Parameters<typeof isRuntimeConversionInProgress>[0] & {
    readonly unitType?: string;
    readonly conversionMode?: Parameters<
      typeof isExplicitQuadVeeVehicleMode
    >[0]['conversionMode'];
    readonly componentDamage?: IComponentDamageState;
    readonly isQuad?: boolean;
  };

export interface IHipCritOptions {
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
  readonly mekLegProfile?: MovementMekLegProfile;
  readonly standUpLegProfile?: MovementStandUpLegProfile;
  readonly convertingNow?: boolean;
}

function isProvenQuadForHipCrit(
  unit: IHipCritUnit,
  options?: IHipCritOptions,
): boolean {
  if (!isBattleMechLikeUnitType(unit.unitType)) return false;
  if (unit.isQuad === true) return true;
  if (unit.isQuad === false) return false;
  if (
    options?.mekLegProfile === 'quad' ||
    options?.standUpLegProfile === 'quad' ||
    options?.unitHeightProfile?.kind === 'quadvee'
  ) {
    return true;
  }
  const canonical = normalizedKey(unit.unitType);
  return isQuadMekStandUpUnitType(canonical) || isQuadVeeUnitType(canonical);
}

/**
 * MegaMek 48fcb2f64 `QuadVee.hasHipCrit` (QuadVee.java:349-354): returns
 * `false` in settled vehicle mode (`CONV_MODE_VEHICLE && !convertingNow`).
 */
function isQuadVeeVehicleHipCritSuppressed(
  unit: IHipCritUnit,
  options?: IHipCritOptions,
): boolean {
  if (
    !isExplicitQuadVeeVehicleMode({
      conversionMode: unit.conversionMode,
      unitType: unit.unitType,
      movementMode: options?.movementMode,
      unitHeightProfile: options?.unitHeightProfile,
    })
  ) {
    return false;
  }
  const convertingNow =
    options?.convertingNow ?? isRuntimeConversionInProgress(unit);
  return !convertingNow;
}

/**
 * `Mek.hasHipCrit` (Mek.java:1410-1433), `QuadMek.locationIsLeg`
 * (QuadMek.java:265-268), `TripodMek.locationIsLeg` (TripodMek.java:101-103),
 * and `QuadVee.hasHipCrit` (QuadVee.java:349-354): a hip crit on a leg that is
 * not destroyed, including Quad front limbs (`left_arm`/`right_arm`) only when
 * Quad identity is proven, and suppressed in settled QuadVee vehicle mode.
 * Where the hip damage carries no location only the aggregate flag is known.
 */
export function hasHipCrit(
  unit: IHipCritUnit,
  options?: IHipCritOptions,
): boolean {
  if (!isBattleMechLikeUnitType(unit.unitType)) return false;
  if (isQuadVeeVehicleHipCritSuppressed(unit, options)) return false;
  const damage = unit.componentDamage;
  const legs = legLocations({
    isQuad: isProvenQuadForHipCrit(unit, options),
    isTripod: true,
  });
  const hipLegs = legs.filter(
    (location) =>
      damage?.actuatorsByLocation?.[location]?.[ActuatorType.HIP] === true,
  );
  if (hipLegs.length > 0) {
    return hipLegs.some((location) => !isLegLost(unit, location));
  }
  return damage?.actuators?.[ActuatorType.HIP] === true;
}
