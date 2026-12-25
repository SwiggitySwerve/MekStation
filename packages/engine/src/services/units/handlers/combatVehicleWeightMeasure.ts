/**
 * Single combat-vehicle (`TestTank`) weight projection into `weightComposition.ts`.
 * Shared by native BLK parsing (`vehicleHandlerWeight.ts`) and live `IVehicle`
 * handler calculations (`vehicleUnitHandlerWeight.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `verifier/TestEntity.java:149-150,584-616,1011-1033,1078-1094`
 * - `verifier/TestTank.java:87-96,178-271,297-299`
 * - `loaders/BLKTankFile.java:139-203,243-314`
 * - `equipment/Engine.java:396-450`
 * - `equipment/EquipmentType.java:138` (`T_STRUCTURE_UNKNOWN = -1`)
 */

import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type { UnitType } from '@/types/unit/BattleMechInterfaces';
import type {
  IVehicle,
  IVehicleMountedEquipment,
  IVehicleTurretSourceContext,
} from '@/types/unit/VehicleInterfaces';
import type { VehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';

import { decodeBlkVehicleEngine } from '@/services/conversion/blkEngineIdentity';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { resolveEquipmentId } from '@/services/units/unitLoaderService/equipmentResolution';
import {
  VehicleOnlyEngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { getNativeWeightLookupToken } from '@/utils/construction/equipmentBV/normalization';
import { resolveVehicleClanArmor } from '@/utils/construction/vehicle/armor';
import { combatVehicleArmorMass } from '@/utils/construction/vehicle/combatArmorMass';
import { getVehicleSourceIdentity } from '@/utils/construction/vehicle/equipmentMounts';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

/**
 * MegaMek T_STRUCTURE_UNKNOWN (EquipmentType.java:138, 48fcb2f64). BLKTankFile
 * stores a `-1` tag verbatim, and TestTank.getStructure:87-95 maps only `1` to
 * Endo Steel, so `-1` weighs through Structure.getWeightStructure's Standard branch.
 */
const T_STRUCTURE_UNKNOWN = -1;

const VALID_GROUND_MOTION_TYPES: ReadonlySet<string> = new Set(
  Object.values(GroundMotionType),
);

export type CombatVehicleWeightFailureKind =
  | 'unresolved-equipment'
  | 'unsupported-subclass'
  | 'invalid-term';

export type CombatVehicleWeightMeasurement =
  | {
      readonly ok: true;
      readonly breakdown: VehicleWeightBreakdown;
      readonly allocated: number;
    }
  | {
      readonly ok: false;
      readonly kind: CombatVehicleWeightFailureKind;
      readonly reason: string;
      readonly alreadyReported?: boolean;
    };

export interface CombatVehicleWeightInput extends IVehicleTurretSourceContext {
  readonly unitType: UnitType.VEHICLE | UnitType.VTOL;
  readonly tonnage: number;
  readonly year?: number;
  readonly techBase: TechBase;
  readonly techBaseMode: TechBaseMode;
  readonly clanChassis?: boolean;
  readonly motionType: GroundMotionType;
  readonly cruiseMP: number | undefined;
  readonly engineType: number;
  readonly clanEngine?: boolean;
  readonly engineRating: number;
  readonly internalStructureType: number;
  readonly armorType: number;
  readonly armorTechLevel?: number;
  readonly armorLayoutError?: string;
  readonly armorSourceError?: string;
  readonly totalArmorPoints: number;
  readonly armorAllocation?: Readonly<Record<string, number>>;
  /** Patchwork only: armor code and points of each location. */
  readonly armorTypeByLocation?: Readonly<Record<string, number>>;
  readonly armorByLocation?: Readonly<Record<string, number>>;
  readonly turret?: IVehicle['turret'];
  readonly secondaryTurret?: IVehicle['secondaryTurret'];
  readonly equipment: readonly IVehicleMountedEquipment[];
  readonly transporters?: readonly string[];
  readonly hasNoControlSystems: boolean;
  readonly extraCrewSeats?: number;
}

/**
 * Native BLK mounts with catalog identities for the shared construction owners,
 * keeping each source token as the mount's source identity. Resolves the native
 * array without rerouting public API identities.
 */
export function resolveNativeVehicleMounts<
  TMount extends IVehicleMountedEquipment,
>(
  equipment: readonly TMount[],
  techBase: TechBase,
  mode: TechBaseMode,
): TMount[] {
  return equipment.map((mount) => {
    const original =
      getVehicleSourceIdentity(mount)?.sourceId ?? mount.equipmentId;
    const { equipmentDef } = resolveEquipmentId(
      getNativeWeightLookupToken(original),
      techBase,
      mode,
      undefined,
      mount.name,
    );
    const equipmentId = equipmentDef?.id ?? mount.equipmentId;
    return {
      ...mount,
      equipmentId,
      isAmmo: isAmmunitionEquipmentId(original),
      ...(equipmentId === original
        ? {}
        : { sourceIdentity: { sourceId: original, resolvedId: equipmentId } }),
    };
  });
}

/** Measure combat-vehicle (`TestTank`) mass via the shared `weightComposition.ts` owner. */
export function measureCombatVehicleWeight(
  input: CombatVehicleWeightInput,
): CombatVehicleWeightMeasurement {
  if (!Number.isFinite(input.tonnage) || input.tonnage <= 0) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid tonnage ${String(input.tonnage)}`,
      alreadyReported: true,
    };
  }
  if (!VALID_GROUND_MOTION_TYPES.has(input.motionType)) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid motionType ${String(input.motionType)}`,
    };
  }
  if (
    input.cruiseMP === undefined ||
    typeof input.cruiseMP !== 'number' ||
    !Number.isInteger(input.cruiseMP) ||
    input.cruiseMP < 0
  ) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid cruiseMP ${String(input.cruiseMP)}`,
    };
  }
  // Do not silently turn an unsupported native structure or armor into Standard.
  if (
    input.internalStructureType !== 0 &&
    input.internalStructureType !== T_STRUCTURE_UNKNOWN
  ) {
    return {
      ok: false,
      kind: 'unsupported-subclass',
      reason: `unsupported combat vehicle internalStructureType ${String(input.internalStructureType)}`,
    };
  }
  if (input.armorLayoutError) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: input.armorLayoutError,
      alreadyReported: true,
    };
  }
  if (input.armorSourceError) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: input.armorSourceError,
    };
  }
  if (
    typeof input.armorType !== 'number' ||
    !Number.isInteger(input.armorType)
  ) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid armorType ${String(input.armorType)}`,
    };
  }
  if (
    input.clanChassis === undefined &&
    input.armorTechLevel === undefined &&
    input.armorType === 1
  ) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason:
        'ambiguous Mixed-tech armor side: armorTechLevel is required for Ferro-Fibrous armor',
    };
  }
  if (
    typeof input.totalArmorPoints !== 'number' ||
    !Number.isSafeInteger(input.totalArmorPoints) ||
    input.totalArmorPoints < 0
  ) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid totalArmorPoints ${String(input.totalArmorPoints)}`,
    };
  }
  // ArmorType.forEntity:96-101 uses TechConstants.isClan, including explicit -1.
  const armorMass = combatVehicleArmorMass({
    armorType: input.armorType,
    clanArmor: resolveVehicleClanArmor(
      input.armorTechLevel,
      input.clanChassis ?? false,
    ),
    clanChassis: input.clanChassis ?? false,
    totalArmorPoints: input.totalArmorPoints,
    armorTypeByLocation: input.armorTypeByLocation,
    armorByLocation: input.armorByLocation,
  });
  if (!armorMass.ok) return armorMass;
  if (
    typeof input.engineType !== 'number' ||
    !Number.isInteger(input.engineType)
  ) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid engineType ${String(input.engineType)}`,
    };
  }
  let decodedEngine: VehicleEngineType;
  try {
    decodedEngine = decodeBlkVehicleEngine(
      input.engineType,
      input.clanEngine ?? input.clanChassis ?? false,
    );
  } catch (error) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  if (
    decodedEngine !== VehicleOnlyEngineType.NONE &&
    (typeof input.engineRating !== 'number' ||
      !Number.isInteger(input.engineRating) ||
      input.engineRating < 10 ||
      input.engineRating > 500)
  ) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `invalid combat vehicle engineRating ${String(input.engineRating)}`,
    };
  }
  if (!Array.isArray(input.equipment)) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: 'missing equipment list',
    };
  }
  if (input.transporters !== undefined && !Array.isArray(input.transporters)) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: 'invalid transporters list',
    };
  }

  const equipment = resolveNativeVehicleMounts(
    input.equipment,
    input.techBase,
    input.techBaseMode,
  );
  const lookup = getEquipmentLookupService();
  const weights = computeVehicleWeightBreakdown(
    {
      unitType: input.unitType,
      tonnage: input.tonnage,
      year: input.year,
      techBase: input.techBase,
      motionType: input.motionType,
      engineType: decodedEngine,
      engineRating: input.engineRating,
      cruiseMP: input.cruiseMP,
      armorType: armorMass.armorType,
      armorTonnage: armorMass.tonnage,
      ...(input.armorAllocation !== undefined
        ? { armorAllocation: input.armorAllocation }
        : {}),
      structureType: VehicleStructureType.STANDARD,
      turret: input.turret ?? null,
      secondaryTurret: input.secondaryTurret ?? null,
      isOmni: input.isOmni,
      baseChassisTurretWeight: input.baseChassisTurretWeight,
      baseChassisSecondaryTurretWeight: input.baseChassisSecondaryTurretWeight,
      baseChassisSponsonPintleWeight: input.baseChassisSponsonPintleWeight,
      equipment,
      powerAmpWeight: 0,
      transporters: input.transporters ?? [],
      hasNoControlSystems: input.hasNoControlSystems,
      extraCrewSeats: input.extraCrewSeats,
    },
    (id, isAmmo) => lookup.getMountedById(id, isAmmo === true),
  );
  if (
    !weights.isComplete ||
    weights.exact === null ||
    weights.remaining === null
  ) {
    if (weights.unresolvedMountIds.length > 0) {
      const detail =
        weights.issues.join('; ') || weights.unresolvedMountIds.join(', ');
      return {
        ok: false,
        kind: 'unresolved-equipment',
        reason: `resolved equipment masses unavailable (${detail})`,
      };
    }
    return {
      ok: false,
      kind: 'invalid-term',
      reason:
        weights.issues.join('; ') ||
        'complete construction terms are unavailable',
    };
  }

  const assessment = assessUnitWeight(weights.exact, input.tonnage, {
    unitType: input.unitType,
  });
  if (!Number.isFinite(assessment.allocated)) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: 'nonfinite allocated mass',
    };
  }
  return {
    ok: true,
    breakdown: weights,
    allocated: assessment.allocated,
  };
}
