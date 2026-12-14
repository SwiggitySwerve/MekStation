import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  MovementType,
  type CombatLocation,
  type IComponentDamageState,
  type IPendingPSR,
  type MovementMekLegProfile,
  type MovementMotiveMode,
  type MovementStandUpLegProfile,
  type MovementUnitHeightProfile,
} from '@/types/gameplay';
import {
  createRunningDamagedGyroPSR,
  createRunningDamagedHipPSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import {
  isQuadMekStandUpUnitType,
  isQuadVeeUnitType,
  normalizedKey,
} from '@/utils/unit/mekUnitTypeTokens';

import { isHeavyDutyGyro } from '../gyroRules';
import {
  isExplicitQuadVeeVehicleMode,
  isRuntimeConversionInProgress,
} from './runtimeConversionMode';
import {
  canFall,
  isBattleMechLikeUnitType,
  type ITerrainPsrMover,
} from './terrainPsrTriggers';

export type RunningDamageStep = {
  readonly kind: string;
  readonly index: number;
};

/** The unit facts the running-with-damage roll reads, taken after the move. */
export interface IRunningDamageMover extends ITerrainPsrMover {
  readonly componentDamage?: IComponentDamageState;
  readonly gyroType?: string;
  readonly destroyedLocations?: readonly string[];
  readonly isQuad?: boolean;
}

export interface IRunningDamageContextOptions {
  readonly movementMode?: MovementMotiveMode;
  readonly unitHeightProfile?: MovementUnitHeightProfile;
  readonly mekLegProfile?: MovementMekLegProfile;
  readonly standUpLegProfile?: MovementStandUpLegProfile;
  readonly convertingNow?: boolean;
}

const STANDARD_LEG_LOCATIONS: readonly CombatLocation[] = [
  'left_leg',
  'right_leg',
  'center_leg',
];

/**
 * MegaMek 48fcb2f64 `QuadMek.locationIsLeg` (QuadMek.java:265-268): QuadMek
 * (and `QuadVee extends QuadMek`, QuadVee.java:58) front legs are `left_arm`
 * and `right_arm`.
 */
const QUAD_LEG_LOCATIONS: readonly CombatLocation[] = [
  'left_leg',
  'right_leg',
  'left_arm',
  'right_arm',
];

/**
 * MegaMek 48fcb2f64 `TWRulesPSR.checkRunningWithDamage` (L62-L77) rolls for a
 * Run or Sprint move; `MoveStep.java` L2257-L2260 makes an evade step a run.
 */
function isRunningMove(movementType: MovementType): boolean {
  return (
    movementType === MovementType.Run ||
    movementType === MovementType.Sprint ||
    movementType === MovementType.Evade
  );
}

/**
 * Gyro hits that count toward the roll: a heavy-duty gyro ignores its first
 * hit (`TWRulesPSR.java` L63-L65).
 */
function effectiveGyroDamage(unit: IRunningDamageMover): number {
  const hits = unit.componentDamage?.gyroHits ?? 0;
  return isHeavyDutyGyro(unit.gyroType) ? hits - 1 : hits;
}

function isProvenQuadForHipCrit(
  unit: IRunningDamageMover,
  options?: IRunningDamageContextOptions,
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
  unit: IRunningDamageMover,
  options?: IRunningDamageContextOptions,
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
  unit: IRunningDamageMover,
  options?: IRunningDamageContextOptions,
): boolean {
  if (!isBattleMechLikeUnitType(unit.unitType)) return false;
  if (isQuadVeeVehicleHipCritSuppressed(unit, options)) return false;
  const damage = unit.componentDamage;
  const legLocations = isProvenQuadForHipCrit(unit, options)
    ? QUAD_LEG_LOCATIONS
    : STANDARD_LEG_LOCATIONS;
  const hipLegs = legLocations.filter(
    (location) =>
      damage?.actuatorsByLocation?.[location]?.[ActuatorType.HIP] === true,
  );
  if (hipLegs.length > 0) {
    const destroyed = new Set(unit.destroyedLocations ?? []);
    return hipLegs.some((location) => !destroyed.has(location));
  }
  return damage?.actuators?.[ActuatorType.HIP] === true;
}

/**
 * The single producer of the running-with-damaged-hip-or-gyro roll. MegaMek
 * 48fcb2f64 makes one roll after the whole move (`MovePathHandler.java`
 * L1282-L1286, `doSkillCheckInPlace`), for a Run or Sprint by a unit that can
 * fall, when the gyro has taken damage that counts or a leg has a hip crit.
 * A hip and a gyro together are still one roll. The roll is stamped with the
 * last step of the path. MekStation keeps separate reason codes; the gyro is
 * tested first, as in the pin's condition (`TWRulesPSR.java` L69-L70).
 */
export function planRunningWithDamagePSR(
  options: IRunningDamageContextOptions & {
    readonly unitId: string;
    readonly unit: IRunningDamageMover | undefined;
    readonly movementType: MovementType;
    readonly steps: readonly RunningDamageStep[];
  },
): IPendingPSR | undefined {
  const { movementType, steps, unit, unitId } = options;
  if (
    !unit ||
    !isRunningMove(movementType) ||
    !canFall(unit, {
      movementMode: options.movementMode,
      unitHeightProfile: options.unitHeightProfile,
      inMovementPhase: true,
      convertingNow: options.convertingNow,
    })
  ) {
    return undefined;
  }
  const lastStep = steps[steps.length - 1];
  if (!lastStep) return undefined;

  if (effectiveGyroDamage(unit) > 0) {
    return createRunningDamagedGyroPSR(unitId, lastStep.index);
  }
  if (hasHipCrit(unit, options)) {
    return createRunningDamagedHipPSR(unitId, lastStep.index);
  }
  return undefined;
}
