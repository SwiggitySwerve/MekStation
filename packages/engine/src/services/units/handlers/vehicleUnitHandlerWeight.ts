/**
 * Combat vehicle (`VehicleUnitHandler`, `VTOLUnitHandler`) unit-level weight
 * calculation and reported-weight validation, delegating to the single
 * `measureCombatVehicleWeight` owner in `combatVehicleWeightMeasure.ts`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:149-150,584-616,993-1033,1078-1094`
 *   - `verifier/TestTank.java:87-96,132-141,148-151,178-271,297-299,841-880`
 *   - `loaders/BLKTankFile.java:82-203,243-274,284-314`
 *   - `loaders/BLKVTOLFile.java:69-199`
 *   - `units/VTOL.java:79-86,116-124,728-741`
 *   - `units/Entity.java:13145-13164`
 * - `mm-data` `50f7efef0c9f775b0258f8283525ed4f906e1985`:
 *   - `data/mekfiles/UnitVerifierOptions.xml:135-137` (`<tank><maxOverweight>0</maxOverweight>`)
 */

import type { IVehicle, IVTOL } from '@/types/unit/VehicleInterfaces';

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { resolveInstalledVehicleArmor } from '@/utils/construction/vehicle/installedVehicleArmor';
import {
  type IUnitOverweightContext,
  unitOverweightErrors,
} from '@/utils/validation/unitWeight';

import {
  type CombatVehicleWeightMeasurement,
  measureCombatVehicleWeight,
} from './combatVehicleWeightMeasure';

type CombatUnitWeightMeasurement =
  | Extract<CombatVehicleWeightMeasurement, { readonly ok: true }>
  | (Extract<CombatVehicleWeightMeasurement, { readonly ok: false }> & {
      readonly rejectInValidation?: boolean;
    });

type CombatVehicleUnit = IVehicle | IVTOL;

function resolveCombatVehicleTechContext(unit: CombatVehicleUnit):
  | {
      readonly techBase: TechBase;
      readonly techBaseMode: TechBaseMode;
      readonly clanChassis: boolean;
    }
  | undefined {
  // BLKFile.java:704-735 (48fcb2f64) gives mixed designs a binary
  // chassis side. Only the equipment lookup uses the mixed mode.
  if (
    unit.techBase !== TechBase.CLAN &&
    unit.techBase !== TechBase.INNER_SPHERE
  ) {
    return undefined;
  }
  const clanChassis = unit.techBase === TechBase.CLAN;
  return {
    techBase: unit.techBase,
    techBaseMode: unit.sourceTechnology?.isMixedTech
      ? TechBaseMode.MIXED
      : clanChassis
        ? TechBaseMode.CLAN
        : TechBaseMode.INNER_SPHERE,
    clanChassis,
  };
}

function appendInstalledTurretLocations(
  structureLocations: readonly string[] | undefined,
  armorByLocation: unknown,
  candidateLocations: readonly string[],
): readonly string[] | undefined {
  if (structureLocations === undefined) return undefined;
  if (!Array.isArray(structureLocations) || structureLocations.length === 0) {
    return structureLocations;
  }

  const locations = [...structureLocations];
  const normalized = new Set(
    locations.map((loc) =>
      typeof loc === 'string' ? loc.trim().toLowerCase() : '',
    ),
  );
  const armorMap =
    armorByLocation &&
    typeof armorByLocation === 'object' &&
    !Array.isArray(armorByLocation)
      ? (armorByLocation as Readonly<Record<string, unknown>>)
      : undefined;
  if (!armorMap) return locations;

  for (const location of candidateLocations) {
    const key = location.trim().toLowerCase();
    if (!normalized.has(key) && Object.hasOwn(armorMap, location)) {
      locations.push(location);
      normalized.add(key);
    }
  }
  return locations;
}

function resolveEffectiveArmorLocations(
  unit: IVehicle,
): readonly string[] | undefined {
  const candidates: string[] = [];
  const hasPrimaryTurret =
    unit.turret !== undefined && unit.turret.type !== TurretType.NONE;
  if (hasPrimaryTurret) candidates.push(VehicleLocation.TURRET);
  const hasSecondaryTurret =
    (unit.secondaryTurret !== undefined &&
      unit.secondaryTurret.type !== TurretType.NONE) ||
    unit.turret?.type === TurretType.DUAL;
  if (hasSecondaryTurret) candidates.push(VehicleLocation.TURRET_2);
  return appendInstalledTurretLocations(
    unit.structureLocations,
    unit.armorByLocation,
    candidates,
  );
}

function resolveCombatArmorAllocation(
  unit: CombatVehicleUnit,
  structureLocations: readonly string[] | undefined,
):
  | {
      readonly ok: true;
      readonly armorAllocation: Readonly<Record<string, number>> | undefined;
    }
  | Extract<CombatUnitWeightMeasurement, { readonly ok: false }> {
  // Guard armor allocation before weightComposition so invalid/negative points
  // fail closed rather than falling back to totalArmorPoints.
  if (unit.armorLayoutError || unit.armorSourceError) {
    return { ok: true, armorAllocation: undefined };
  }
  const installedArmor = resolveInstalledVehicleArmor({
    structureLocations,
    armorByLocation: unit.armorByLocation,
  });
  if (!installedArmor.ok) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: installedArmor.reason,
    };
  }
  return { ok: true, armorAllocation: installedArmor.armorByLocation };
}

function unwrapCombatVehicleWeight(
  measured: CombatUnitWeightMeasurement,
): number {
  if (!measured.ok) {
    throw new Error(
      `Combat vehicle handler weight is incomplete: ${measured.reason}`,
    );
  }
  return measured.allocated;
}

function validateCombatVehicleReportedWeight(
  unit: CombatVehicleUnit,
  context: IUnitOverweightContext,
  measured: CombatUnitWeightMeasurement,
): string[] {
  const vehicleContext: IUnitOverweightContext = {
    ...context,
    unitType: context.unitType ?? unit.unitType,
    isSupportVehicle: false,
  };
  if (measured.ok) {
    const errors = unitOverweightErrors(
      measured.allocated,
      unit.tonnage,
      vehicleContext,
    );
    if (unit.totalWeight === measured.allocated) return errors;
    const reported = unitOverweightErrors(
      unit.totalWeight,
      unit.tonnage,
      vehicleContext,
    );
    return [...new Set([...errors, ...reported])];
  }

  const reported = unitOverweightErrors(
    unit.totalWeight,
    unit.tonnage,
    vehicleContext,
  );
  if (
    measured.kind === 'unresolved-equipment' ||
    measured.alreadyReported ||
    (measured.kind === 'unsupported-subclass' && !measured.rejectInValidation)
  ) {
    return reported;
  }
  return [
    ...new Set([
      `Combat vehicle handler weight is incomplete: ${measured.reason}`,
      ...reported,
    ]),
  ];
}

/** Measure current combat vehicle mass from live `IVehicle` fields. */
export function measureVehicleUnitWeight(
  unit: IVehicle,
): CombatUnitWeightMeasurement {
  if (unit.unitType !== UnitType.VEHICLE) {
    return {
      ok: false,
      kind: 'unsupported-subclass',
      reason: `unsupported combat vehicle unitType ${String(unit.unitType)}`,
      rejectInValidation: true,
    };
  }
  if (unit.motionType === GroundMotionType.VTOL) {
    return {
      ok: false,
      kind: 'unsupported-subclass',
      reason:
        'VTOL motionType belongs to VTOLUnitHandler, not VehicleUnitHandler',
      rejectInValidation: true,
    };
  }
  const tech = resolveCombatVehicleTechContext(unit);
  if (!tech) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid techBase ${String(unit.techBase)}`,
    };
  }
  if (!unit.movement || typeof unit.movement !== 'object') {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: 'missing movement profile',
    };
  }
  const armor = resolveCombatArmorAllocation(
    unit,
    resolveEffectiveArmorLocations(unit),
  );
  if (!armor.ok) return armor;

  return measureCombatVehicleWeight({
    unitType: UnitType.VEHICLE,
    tonnage: unit.tonnage,
    year: unit.metadata?.year,
    techBase: tech.techBase,
    techBaseMode: tech.techBaseMode,
    clanChassis: tech.clanChassis,
    motionType: unit.motionType,
    cruiseMP: unit.movement.cruiseMP,
    engineType: unit.engineType,
    clanEngine: unit.clanEngine,
    engineRating: unit.engineRating,
    internalStructureType: unit.internalStructureType,
    armorType: unit.armorType,
    armorTechLevel: unit.armorTechLevel,
    armorLayoutError: unit.armorLayoutError,
    armorSourceError: unit.armorSourceError,
    totalArmorPoints: unit.totalArmorPoints,
    armorAllocation: armor.armorAllocation,
    armorTypeByLocation: unit.armorTypeByLocation,
    armorByLocation: armor.armorAllocation,
    turret: unit.turret,
    secondaryTurret: unit.secondaryTurret,
    isOmni: unit.isOmni,
    baseChassisTurretWeight: unit.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight: unit.baseChassisSecondaryTurretWeight,
    baseChassisSponsonPintleWeight: unit.baseChassisSponsonPintleWeight,
    equipment: unit.equipment,
    transporters: unit.transporters,
    extraCrewSeats: unit.extraCrewSeats,
    hasNoControlSystems: unit.hasNoControlSystems === true,
  });
}

/** Number-only handler API: returns hundredths-allocated mass or throws honestly. */
export function calculateVehicleUnitWeight(unit: IVehicle): number {
  return unwrapCombatVehicleWeight(measureVehicleUnitWeight(unit));
}

/**
 * Re-evaluate current represented combat vehicle weight during `validate()`
 * while preserving explicit `unit.totalWeight` budget checks and leaving
 * unresolved-catalog / unrepresented-subclass loads non-destructive.
 */
export function validateVehicleReportedWeight(
  unit: IVehicle,
  context: IUnitOverweightContext,
): string[] {
  return validateCombatVehicleReportedWeight(
    unit,
    context,
    measureVehicleUnitWeight(unit),
  );
}

function resolveEffectiveVTOLArmorLocations(
  unit: IVTOL,
): readonly string[] | undefined {
  const hasChinTurret =
    unit.chinTurret !== undefined && unit.chinTurret.type !== TurretType.NONE;
  return appendInstalledTurretLocations(
    unit.structureLocations,
    unit.armorByLocation,
    hasChinTurret ? [VTOLLocation.TURRET] : [],
  );
}

/** Measure current combat VTOL mass from live `IVTOL` fields. */
export function measureVTOLUnitWeight(
  unit: IVTOL,
): CombatUnitWeightMeasurement {
  if (unit.unitType !== UnitType.VTOL) {
    return {
      ok: false,
      kind: 'unsupported-subclass',
      reason: `unsupported VTOL unitType ${String(unit.unitType)}`,
      rejectInValidation: true,
    };
  }
  if (unit.motionType !== GroundMotionType.VTOL) {
    return {
      ok: false,
      kind: 'unsupported-subclass',
      reason: `motionType ${String(unit.motionType)} does not belong to VTOLUnitHandler`,
      rejectInValidation: true,
    };
  }
  // VTOL.java:83-84,116-124 & BLKVTOLFile.java:132-133: at most one chin turret, never dual/sponson.
  if (
    unit.chinTurret !== undefined &&
    (unit.chinTurret === null ||
      typeof unit.chinTurret !== 'object' ||
      (unit.chinTurret.type !== TurretType.NONE &&
        unit.chinTurret.type !== TurretType.CHIN))
  ) {
    const typeValue =
      unit.chinTurret && typeof unit.chinTurret === 'object'
        ? unit.chinTurret.type
        : unit.chinTurret;
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `VTOL chinTurret only supports None or Chin configuration, got ${String(typeValue)}`,
    };
  }
  const tech = resolveCombatVehicleTechContext(unit);
  if (!tech) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid techBase ${String(unit.techBase)}`,
    };
  }
  if (!unit.movement || typeof unit.movement !== 'object') {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: 'missing movement profile',
    };
  }
  const armor = resolveCombatArmorAllocation(
    unit,
    resolveEffectiveVTOLArmorLocations(unit),
  );
  if (!armor.ok) return armor;

  return measureCombatVehicleWeight({
    unitType: UnitType.VTOL,
    tonnage: unit.tonnage,
    year: unit.metadata?.year,
    techBase: tech.techBase,
    techBaseMode: tech.techBaseMode,
    clanChassis: tech.clanChassis,
    motionType: unit.motionType,
    cruiseMP: unit.movement.cruiseMP,
    engineType: unit.engineType,
    clanEngine: unit.clanEngine,
    engineRating: unit.engineRating,
    // BLKVTOLFile.java:117-121 defaults omitted <internal_type> to Standard (0).
    internalStructureType:
      unit.internalStructureType === undefined ? 0 : unit.internalStructureType,
    armorType: unit.armorType,
    armorTechLevel: unit.armorTechLevel,
    armorLayoutError: unit.armorLayoutError,
    armorSourceError: unit.armorSourceError,
    totalArmorPoints: unit.totalArmorPoints,
    armorAllocation: armor.armorAllocation,
    armorTypeByLocation: unit.armorTypeByLocation,
    armorByLocation: armor.armorAllocation,
    turret: unit.chinTurret,
    // BLKVTOLFile.java:132-133,190-196 never installs a secondary turret or reads baseChassisTurret2Weight.
    secondaryTurret: undefined,
    isOmni: unit.isOmni,
    baseChassisTurretWeight: unit.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight: undefined,
    baseChassisSponsonPintleWeight: unit.baseChassisSponsonPintleWeight,
    equipment: unit.equipment,
    transporters: unit.transporters,
    extraCrewSeats: unit.extraCrewSeats,
    // Unlike BLKTankFile.java:268-270, BLKVTOLFile never reads hasNoControlSystems.
    hasNoControlSystems: false,
  });
}

/** Number-only VTOL handler API: returns hundredths-allocated mass or throws honestly. */
export function calculateVTOLUnitWeight(unit: IVTOL): number {
  return unwrapCombatVehicleWeight(measureVTOLUnitWeight(unit));
}

/**
 * Re-evaluate current represented combat VTOL weight during `validate()`
 * while preserving explicit `unit.totalWeight` budget checks and leaving
 * unresolved-catalog / unrepresented-subclass loads non-destructive.
 */
export function validateVTOLReportedWeight(
  unit: IVTOL,
  context: IUnitOverweightContext,
): string[] {
  return validateCombatVehicleReportedWeight(
    unit,
    context,
    measureVTOLUnitWeight(unit),
  );
}
