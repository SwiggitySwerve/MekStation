/**
 * Vehicle Status Bar weight figures.
 *
 * Every term comes from the construction helpers that the validation
 * pipeline uses, so the bar and the validator describe the same vehicle.
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { type VehicleEngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getWeightFreeEngineHeatSinks } from '@/utils/construction/engineCalculations';
import { roundStandardConstructionMass } from '@/utils/construction/roundedMass';
import { computeVehicleInstalledEngineWeight } from '@/utils/construction/vehicle/engine';
import {
  computePowerAmplifierWeight,
  requiresPowerAmplifiers,
} from '@/utils/construction/vehicle/powerAmplifier';
import { computeVehicleStructureWeight } from '@/utils/construction/vehicle/structure';
import { isValidWeight } from '@/utils/physical/weightUtils';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import type { VehicleStructureType } from './structure';

import { resolveEffectiveVehicleArmorWeight } from './armor';
import {
  computeVehicleControlsLiftWeights,
  type VehicleControlsLiftContext,
} from './controlsLift';
import { EXTRA_CREW_SEAT_TONS } from './crew';
import { isSmallSupportVehicle } from './engine';
import {
  computeVehicleMountedWeightFigures,
  type EquipmentResolver,
  type VehicleMountedWeightState,
  type VehicleMountedWeightBreakdown,
} from './mountedWeight';
import { ceilSupportWeight } from './supportRounding';
import { computeSupportTransportWeights } from './supportTransport';
import { computeSupportStructureWeight } from './supportWeight';
export type {
  EquipmentResolver,
  TestTankMountedEquipmentTerms,
} from './mountedWeight';

/**
 * Charge rule applied before comparing vehicle weight against chassis mass.
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`EntityWeightClass.java:76`,
 * `RoundWeight.java:84-88`, `TestSupportVehicle.java:756-765`): small support
 * vehicles (< 5 t) round completed mass up to whole kilograms (after gram
 * truncation to suppress binary64 noise); >= 5 t support and non-support
 * vehicles keep raw exact sums for the local 0.01 t boundary without a half-ton
 * verifier ceiling. Idempotent on already kg-ceiled values (no double ceiling).
 */
export function resolveVehicleChargedWeight(
  totalWeight: number,
  tonnage: number,
  unitType?: UnitType,
): number {
  return unitType === UnitType.SUPPORT_VEHICLE &&
    isSmallSupportVehicle(tonnage) &&
    isValidWeight(totalWeight)
    ? ceilSupportWeight(totalWeight, tonnage)
    : totalWeight;
}

/**
 * MegaMek `TestTank` final rounded construction mass (`TestEntity.calculateWeight`),
 * using the shared `roundStandardConstructionMass` owner (nearest kg, then ceil
 * to 0.5 t).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestEntity.java:147-150`: `isSupportVehicle()` routes to `TestSupportVehicle`;
 *   combat tanks (`Tank.java:3122-3123`) and combat VTOLs (`VTOL.java:75,739-740`)
 *   route to `TestTank`.
 * - `TestEntity.java:339-341,355-357,993-1003,2069-2078`: `TestTank` inherits
 *   `calculateWeight()` without kg-standard (`round(KILO)` then `ceil(HALF_TON)`).
 * - `TestSupportVehicle.java:756-775`: support vehicles use a different final
 *   rounding rule, so they stay unavailable (`null`) here.
 */
function resolveTestTankVerifierRounded(
  exact: number | null,
  unitType: VehicleWeightState['unitType'],
): number | null {
  if (
    exact === null ||
    (unitType !== undefined &&
      unitType !== UnitType.VEHICLE &&
      unitType !== UnitType.VTOL)
  ) {
    return null;
  }
  const rounded = roundStandardConstructionMass(exact);
  return isValidWeight(rounded) ? rounded : null;
}

export interface VehicleWeightState
  extends
    VehicleControlsLiftContext,
    Omit<VehicleMountedWeightState, keyof VehicleControlsLiftContext> {
  engineRating: number;
  engineType: VehicleEngineType;
  cruiseMP: number;
  engineTechRating?: number;
  structuralTechRating?: number;
  structureType: VehicleStructureType;
  armorTonnage: number;
  armorType?: ArmorTypeEnum;
  armorAllocation?: Readonly<Record<string, number>>;
  usesBarArmor?: boolean;
  barRating?: number | null;
  barMaterialRating?: number;
  armorTechRating?: number;
  powerAmpWeight: number;
  techBase?: TechBase;
  transporters?: readonly string[];
  fuelTonnage?: number;
  /** Combat vehicle crew seats beyond the required crew. */
  extraCrewSeats?: number;
}

export interface VehicleWeightBreakdown extends VehicleMountedWeightBreakdown {
  /** Heat-neutral sinks; support vehicles have no free sinks (and none under 5 t). */
  heatSinks?: number | null;
  engine: number;
  controls: number | null;
  lift: number;
  structure: number;
  armor: number;
  powerAmplifiers: number | null;
  carryingSpace?: number | null;
  /** Support-vehicle fuel allocation in tons; omitted when unstated. */
  fuel?: number | null;
  /** Completed component sum before local display or native final rounding. */
  exact: number | null;
  /**
   * MegaMek `TestTank` final rounded mass (`roundStandardConstructionMass(exact)`)
   * for combat vehicles and VTOLs; `null` for support vehicles, unsupported types,
   * or missing/invalid exact mass. Local 0.01 t assessment stays independent.
   */
  verifierRounded: number | null;
  remaining: number | null;
  isComplete: boolean;
}

/**
 * Tonnage of every figure the bar subtracts from the vehicle's tonnage.
 * Unknown mounted terms remain unavailable through the remaining budget.
 */
export function computeVehicleWeightFigures(
  state: VehicleWeightState,
  resolve: EquipmentResolver,
): VehicleWeightBreakdown &
  Pick<
    ReturnType<typeof computeVehicleMountedWeightFigures>,
    'primarySummary' | 'secondarySummary'
  > {
  const engine = computeVehicleInstalledEngineWeight(state);
  const {
    rawWeaponHeat,
    primarySummary: _primary,
    secondarySummary: _secondary,
    mounts: _mounts,
    ...mounted
  } = computeVehicleMountedWeightFigures(
    { ...state, engineWeight: engine },
    resolve,
  );
  // Engine.java:480-493; TestTank.java:264-270 and TestEntity.java:980-981,
  // MegaMek 48fcb2f64a1b. Combat sinks weigh one ton beyond the free allowance.
  // Support vehicles get no free sinks and a small one (< 5 t) needs none:
  // TestSupportVehicle.java:917-931.
  const isSupport = state.unitType === UnitType.SUPPORT_VEHICLE;
  const smallSupport = isSupport && isSmallSupportVehicle(state.tonnage);
  const freeHeatSinks = isSupport
    ? 0
    : getWeightFreeEngineHeatSinks(state.engineType);
  const heatSinks = smallSupport
    ? 0
    : rawWeaponHeat === null
      ? null
      : Math.max(
          0,
          rawWeaponHeat +
            (state.armorType === ArmorTypeEnum.STEALTH ? 10 : 0) -
            freeHeatSinks,
        );
  const { equipment, energyWeapons, turret, secondaryTurret } = mounted;

  const structure = isSupport
    ? computeSupportStructureWeight(state)
    : computeVehicleStructureWeight(
        state.tonnage,
        state.structureType,
        state.motionType,
      );
  const armor = resolveEffectiveVehicleArmorWeight(state);
  // A vehicle that needs amplifiers carries at least the required weight,
  // even before the store has derived `powerAmpWeight`.
  // TestSupportVehicle.java:871-875 & TestTank.java:740-742 (MegaMek 48fcb2f64a1b):
  // small support vehicles (< 5 t) use infantry weapons and need 0 t power amps.
  const requiredAmps =
    !smallSupport && requiresPowerAmplifiers(state.engineType)
      ? energyWeapons === null
        ? null
        : computePowerAmplifierWeight(energyWeapons)
      : 0;
  const powerAmplifiers =
    requiredAmps === null || !isValidWeight(state.powerAmpWeight)
      ? null
      : Math.max(state.powerAmpWeight, requiredAmps);
  const issues = [...mounted.issues];
  // TestEntity.java:1995-2003 & TestSupportVehicle.java:818-834 (48fcb2f64a1b):
  // reuse the shared transport owner; quarters/seats are support controls
  // (never added to carryingSpace), while combat vehicles keep 5% controls.
  let transport: ReturnType<typeof computeSupportTransportWeights> | null =
    null;
  let transportError: string | null = null;
  try {
    transport = computeSupportTransportWeights(
      state.transporters ?? [],
      state.techBase === TechBase.CLAN,
    );
  } catch (error) {
    transportError =
      error instanceof Error
        ? error.message
        : 'Transporter mass is unresolved or invalid';
  }
  const resolvedTransport =
    transport?.unresolved.length === 0 ? transport : null;
  // TestTank.java:296-298: extra crew seats add to the carrying space.
  const seats = (state.extraCrewSeats ?? 0) * EXTRA_CREW_SEAT_TONS;
  const carryingSpace = resolvedTransport
    ? resolvedTransport.carryingSpace + seats
    : null;
  if (transportError !== null) {
    issues.push(transportError);
  } else if (transport !== null && transport.unresolved.length > 0) {
    issues.push(
      `Unresolved carrying space: ${transport.unresolved.join(', ')}`,
    );
  }
  if (heatSinks === null)
    issues.push('Heat sink mass is unresolved or invalid');
  if (powerAmplifiers === null)
    issues.push('Power amplifier mass is unresolved or invalid');

  // TestSupportVehicle.java:773-774,798-804 (MegaMek 48fcb2f64a1b):
  // support vehicles add explicit fuel tonnage before final rounding.
  const fuel = !isSupport
    ? 0
    : state.fuelTonnage === undefined
      ? 0
      : isValidWeight(state.fuelTonnage)
        ? state.fuelTonnage === 0
          ? 0
          : state.fuelTonnage
        : null;
  if (fuel === null) issues.push('Fuel mass is unresolved or invalid');

  const { controls: chassisControls, lift } =
    computeVehicleControlsLiftWeights(state);
  const controls = isSupport
    ? (resolvedTransport?.controls ?? null)
    : chassisControls;

  const invalidBaseChassisFireConWeight =
    isSupport &&
    state.baseChassisFireConWeight !== undefined &&
    !isValidWeight(state.baseChassisFireConWeight);

  const totalUsed =
    equipment === null ||
    turret === null ||
    secondaryTurret === null ||
    powerAmplifiers === null ||
    controls === null ||
    carryingSpace === null ||
    heatSinks === null ||
    fuel === null ||
    invalidBaseChassisFireConWeight
      ? null
      : engine +
        controls +
        lift +
        structure +
        armor +
        equipment +
        turret +
        secondaryTurret +
        powerAmplifiers +
        heatSinks +
        carryingSpace +
        fuel;
  // Raw component sums stay exact; small support vehicles (< 5 t) apply
  // pinned kg ceiling before shared assessUnitWeight comparison, while >= 5 t
  // support and non-support vehicles keep the local 0.01 t boundary.
  const remaining =
    totalUsed === null
      ? null
      : assessUnitWeight(
          resolveVehicleChargedWeight(totalUsed, state.tonnage, state.unitType),
          state.tonnage,
          {
            unitType: state.unitType,
            isSupportVehicle: isSupport,
          },
        ).remaining;
  const finiteRemaining =
    remaining !== null && Number.isFinite(remaining) ? remaining : null;
  if (remaining !== null && finiteRemaining === null)
    issues.push('Remaining mass is nonfinite');
  const exact =
    totalUsed !== null && Number.isFinite(totalUsed) ? totalUsed : null;
  const verifierRounded = resolveTestTankVerifierRounded(exact, state.unitType);
  return {
    ...mounted,
    primarySummary: _primary,
    secondarySummary: _secondary,
    heatSinks,
    engine,
    controls,
    lift,
    structure,
    armor,
    powerAmplifiers,
    ...(state.transporters === undefined && !seats ? {} : { carryingSpace }),
    ...(isSupport && state.fuelTonnage !== undefined ? { fuel } : {}),
    issues,
    exact,
    verifierRounded,
    remaining: finiteRemaining,
    isComplete: finiteRemaining !== null,
  };
}

/** Preserve the existing public breakdown shape for status and validation. */
export function computeVehicleWeightBreakdown(
  state: VehicleWeightState,
  resolve: EquipmentResolver,
): VehicleWeightBreakdown {
  const {
    primarySummary: _primary,
    secondarySummary: _secondary,
    ...weights
  } = computeVehicleWeightFigures(state, resolve);
  return weights;
}
