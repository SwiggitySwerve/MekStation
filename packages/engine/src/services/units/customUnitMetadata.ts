/**
 * Custom Unit Metadata & Weight-Class Projection — Pure Shared Owner
 *
 * Single pure owner for projecting persisted SQLite index columns (`tonnage`,
 * `tech_base`, `era`, `rules_level`, `unit_type`), validating explicit design
 * tonnage at the repository write boundary, and resolving custom-library index
 * weight classes across `UnitRepository` and `VersionRepository`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:76,92-93,100-104,277-318`
 *   (aerospace, fixed-wing support `< 5 t` `LESS_THAN_5`, DropShip and capital bands)
 * - `megamek/src/megamek/common/loaders/BLKBattleArmorFile.java:90` and
 *   `megamek/src/megamek/common/verifier/TestInfantry.java:550`
 *   (BattleArmor and Conventional Infantry carry no chassis `<tonnage>` tag)
 */

import type { ResultType } from '@/types/common/result';
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { getWeightClass, type WeightClass } from '@/types/enums/WeightClass';
import { BLK_UNIT_TYPE_MAP } from '@/types/formats/BlkFormat';
import {
  type ICustomUnitIndexEntry,
  type ICustomUnitRecord,
  type IUnitOperationError,
  UnitErrorCode,
} from '@/types/persistence/UnitPersistence';
import { Era, getUnitEra } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isUnitFamily } from '@/types/unit/UnitIndex';
import {
  getAerospaceWeightClass,
  isAerospaceOrCapitalUnitType,
} from '@/utils/construction/aerospace/weightClass';
import { getSavedVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';
import { itemAt } from '@/utils/indexed';
import { unitTechFields } from '@/utils/unit/unitTechLabel';

import { getFamilyForUnitType } from './unitLoaderService/definitionTypes';
import { getPersonnelUnitWeightClass } from './unitWeightClass';

export interface CustomUnitMetadata {
  readonly tonnage: number;
  readonly techBase: string;
  readonly era: string;
  readonly rulesLevel: string;
  readonly unitType: string;
}

export const DEFAULT_CUSTOM_UNIT_METADATA: CustomUnitMetadata = {
  tonnage: 0,
  techBase: TechBase.INNER_SPHERE,
  era: Era.LATE_SUCCESSION_WARS,
  rulesLevel: RulesLevel.STANDARD,
  unitType: UnitType.BATTLEMECH,
};

export type CustomUnitMetadataProjectionResult = ResultType<
  CustomUnitMetadata,
  IUnitOperationError
>;

export interface SavedCustomUnitWeightClassInput {
  readonly tonnage: number;
  readonly unitType: string | undefined;
  readonly motionType?: unknown;
  readonly weightClass?: unknown;
  readonly editorWeightClass?: unknown;
  readonly subType?: unknown;
  readonly aerospaceSubType?: unknown;
  readonly isFixedWingSupport?: unknown;
  readonly editorAerospaceSubType?: unknown;
  readonly editorIsFixedWingSupport?: unknown;
}

export interface PriorVersionSnapshot {
  readonly version: number;
  readonly data: string;
  readonly revertSource: number | null;
}

/** Database row projection for the `custom_units` table. */
export interface CustomUnitRow {
  family?: unknown;
  /** Listed rows only: the saved motionType, which sizes support vehicles. */
  motion_type?: unknown;
  weight_class?: unknown;
  editor_weight_class?: unknown;
  /** Listed rows only: aerospace subtype / Fixed-Wing Support discriminators. */
  sub_type?: unknown;
  aerospace_sub_type?: unknown;
  is_fixed_wing_support?: unknown;
  editor_aerospace_sub_type?: unknown;
  editor_is_fixed_wing_support?: unknown;
  /** Listed rows only: the design's year, which decides the listed era. */
  year?: unknown;
  id: string;
  chassis: string;
  variant: string;
  tonnage: number;
  tech_base: string;
  era: string;
  rules_level: string;
  unit_type: string;
  data: string;
  current_version: number;
  created_at: string;
  updated_at: string;
}

export function mapCustomUnitRowToRecord(
  row: CustomUnitRow,
): ICustomUnitRecord {
  return {
    id: row.id,
    chassis: row.chassis,
    variant: row.variant,
    tonnage: row.tonnage,
    techBase: row.tech_base as TechBase,
    era: row.era as Era,
    rulesLevel: row.rules_level as RulesLevel,
    unitType: row.unit_type,
    data: row.data,
    currentVersion: row.current_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCustomUnitRowToIndexEntry(
  row: CustomUnitRow,
): ICustomUnitIndexEntry & Pick<IUnitIndexEntry, 'family'> {
  return {
    ...(isUnitFamily(row.family) && row.family !== 'battlemechs'
      ? { family: row.family }
      : {}),
    id: row.id,
    chassis: row.chassis,
    variant: row.variant,
    tonnage: row.tonnage,
    ...unitTechFields(row.tech_base),
    // The list shows the year's era; the record keeps the saved string.
    era: getUnitEra(row.year, row.era as Era) as Era,
    ...(typeof row.year === 'number' ? { year: row.year } : {}),
    rulesLevel: row.rules_level as RulesLevel,
    unitType: row.unit_type,
    weightClass: getSavedCustomUnitWeightClass({
      tonnage: row.tonnage,
      unitType: row.unit_type,
      motionType: row.motion_type,
      weightClass: row.weight_class,
      editorWeightClass: row.editor_weight_class,
      subType: row.sub_type,
      aerospaceSubType: row.aerospace_sub_type,
      isFixedWingSupport: row.is_fixed_wing_support,
      editorAerospaceSubType: row.editor_aerospace_sub_type,
      editorIsFixedWingSupport: row.editor_is_fixed_wing_support,
    }),
    currentVersion: row.current_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function isUnitDataRecord(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : undefined;
}

function hasExplicitTonnage(unitData: Record<string, unknown>): boolean {
  return Object.hasOwn(unitData, 'tonnage') && unitData.tonnage !== undefined;
}

function isJsonTruthyBoolean(value: unknown): boolean {
  // SQLite `json_extract` returns integer 1/0 for JSON booleans.
  return value === true || value === 1;
}

function normalizeUnitTypeForClassification(
  unitType: string | undefined,
): string | undefined {
  if (unitType === undefined) return undefined;
  if (Object.hasOwn(BLK_UNIT_TYPE_MAP, unitType)) {
    return BLK_UNIT_TYPE_MAP[unitType];
  }
  if (unitType === 'SupportVehicle') {
    return UnitType.SUPPORT_VEHICLE;
  }
  return unitType;
}

function allowsZeroExplicitTonnage(
  unitData: Record<string, unknown>,
  effectiveUnitType: string,
): boolean {
  const mappedUnitType =
    normalizeUnitTypeForClassification(effectiveUnitType) ?? effectiveUnitType;
  const unitTypeFamily = getFamilyForUnitType(mappedUnitType);
  const explicitFamily = isUnitFamily(unitData.family)
    ? unitData.family
    : undefined;
  const hasExplicitUnitType =
    readNonEmptyString(unitData.unitType) !== undefined;
  const family = hasExplicitUnitType
    ? (unitTypeFamily ?? explicitFamily)
    : (explicitFamily ?? unitTypeFamily);
  return family === 'infantry' || family === 'battlearmor';
}

/** Whether a payload explicitly provides all five persisted metadata columns. */
export function hasCompleteCustomUnitMetadata(
  unitData: Record<string, unknown>,
): boolean {
  return (
    hasExplicitTonnage(unitData) &&
    readNonEmptyString(unitData.unitType) !== undefined &&
    readNonEmptyString(unitData.techBase) !== undefined &&
    readNonEmptyString(unitData.era) !== undefined &&
    readNonEmptyString(unitData.rulesLevel) !== undefined
  );
}

/**
 * Common metadata projection shared by `UnitRepository.create`,
 * `UnitRepository.update`, and `VersionRepository.revert`.
 *
 * Preserves exact raw design tonnage (e.g. `4.999 t`) without rounding,
 * rejects invalid explicit design tonnage at the write boundary, and preserves
 * sparse valid designs and tonnageless personnel families without inferring
 * mass from data not present.
 */
export function projectCustomUnitMetadata(
  unitData: unknown,
  fallback: CustomUnitMetadata = DEFAULT_CUSTOM_UNIT_METADATA,
): CustomUnitMetadataProjectionResult {
  if (!isUnitDataRecord(unitData)) {
    return {
      success: false,
      error: {
        message: 'Unit data must be an object.',
        errorCode: UnitErrorCode.VALIDATION_ERROR,
      },
    };
  }

  const unitType = readNonEmptyString(unitData.unitType) ?? fallback.unitType;
  const techBase = readNonEmptyString(unitData.techBase) ?? fallback.techBase;
  const era = readNonEmptyString(unitData.era) ?? fallback.era;
  const rulesLevel =
    readNonEmptyString(unitData.rulesLevel) ?? fallback.rulesLevel;

  let tonnage = fallback.tonnage;
  if (hasExplicitTonnage(unitData)) {
    const rawTonnage = unitData.tonnage;
    if (typeof rawTonnage !== 'number' || !Number.isFinite(rawTonnage)) {
      return {
        success: false,
        error: {
          message: `Invalid design tonnage: expected a finite number, received ${String(rawTonnage)}.`,
          errorCode: UnitErrorCode.VALIDATION_ERROR,
        },
      };
    }
    if (
      rawTonnage < 0 ||
      (rawTonnage === 0 && !allowsZeroExplicitTonnage(unitData, unitType))
    ) {
      return {
        success: false,
        error: {
          message: `Invalid design tonnage (${rawTonnage}) for unit type "${unitType}".`,
          errorCode: UnitErrorCode.VALIDATION_ERROR,
        },
      };
    }
    tonnage = rawTonnage === 0 ? 0 : rawTonnage;
  }

  return {
    success: true,
    data: {
      tonnage,
      techBase,
      era,
      rulesLevel,
      unitType,
    },
  };
}

/**
 * Reconstruct the effective fallback metadata immediately preceding a sparse
 * target version during `VersionRepository.revert`, starting from create
 * defaults whenever version 1 is still present in history.
 */
export function resolveRevertFallbackMetadata(
  priorVersions: readonly PriorVersionSnapshot[],
  currentMetadata: CustomUnitMetadata,
  targetRevertSource: number | null = null,
): CustomUnitMetadata {
  if (targetRevertSource === 1) {
    return DEFAULT_CUSTOM_UNIT_METADATA;
  }
  if (priorVersions.length === 0) {
    return DEFAULT_CUSTOM_UNIT_METADATA;
  }
  let effective =
    itemAt(priorVersions, 0).version === 1
      ? DEFAULT_CUSTOM_UNIT_METADATA
      : currentMetadata;
  const byVersion = new Map<number, CustomUnitMetadata>();

  for (const snapshot of priorVersions) {
    if (
      snapshot.revertSource !== null &&
      byVersion.has(snapshot.revertSource)
    ) {
      effective = byVersion.get(snapshot.revertSource)!;
    } else {
      try {
        const parsed: unknown = JSON.parse(snapshot.data);
        const projected = projectCustomUnitMetadata(parsed, effective);
        if (projected.success) {
          effective = projected.data;
        }
      } catch {
        // Ignore unparseable historical rows while reconstructing fallback.
      }
    }
    byVersion.set(snapshot.version, effective);
  }

  if (targetRevertSource !== null && byVersion.has(targetRevertSource)) {
    return byVersion.get(targetRevertSource)!;
  }
  return effective;
}

/** Browser and detail readers expose the JSON facts extracted by UnitRepository.list. */
export function getSavedUnitWeightClassFromData(
  tonnage: number,
  unitType: string | undefined,
  data: unknown,
): WeightClass {
  const saved = isUnitDataRecord(data) ? data : {};
  const aerospace = isUnitDataRecord(saved.aerospaceEditor)
    ? saved.aerospaceEditor
    : {};
  return getSavedCustomUnitWeightClass({
    tonnage,
    unitType,
    motionType: saved.motionType,
    weightClass: saved.weightClass,
    editorWeightClass: isUnitDataRecord(saved.smallUnitEditor)
      ? saved.smallUnitEditor.weightClass
      : undefined,
    subType: saved.subType,
    aerospaceSubType: saved.aerospaceSubType,
    isFixedWingSupport: saved.isFixedWingSupport,
    editorAerospaceSubType: aerospace.aerospaceSubType,
    editorIsFixedWingSupport: aerospace.isFixedWingSupport,
  });
}

/**
 * Resolve the weight class of a saved custom unit row using the family-specific
 * pinned owners for personnel, aerospace/capital, vehicles/support
 * and the historical BattleMech fallback for sparse records.
 */
export function getSavedCustomUnitWeightClass(
  input: SavedCustomUnitWeightClassInput,
): WeightClass {
  const mappedUnitType = normalizeUnitTypeForClassification(input.unitType);
  const personnel = getPersonnelUnitWeightClass(
    mappedUnitType,
    input.tonnage,
    input.weightClass,
    input.editorWeightClass,
  );
  if (personnel !== undefined) return personnel;
  const subType =
    readNonEmptyString(input.subType) ??
    readNonEmptyString(input.aerospaceSubType) ??
    readNonEmptyString(input.editorAerospaceSubType);
  const isFixedWingSupport =
    input.isFixedWingSupport !== undefined && input.isFixedWingSupport !== null
      ? isJsonTruthyBoolean(input.isFixedWingSupport)
      : isJsonTruthyBoolean(input.editorIsFixedWingSupport);

  if (
    isAerospaceOrCapitalUnitType(input.unitType) ||
    isAerospaceOrCapitalUnitType(mappedUnitType) ||
    input.unitType === AerospaceSubType.CONVENTIONAL_FIGHTER ||
    subType === 'FixedWingSupport' ||
    isFixedWingSupport
  ) {
    return getAerospaceWeightClass(input.tonnage, {
      unitType: input.unitType ?? mappedUnitType,
      subType,
      isFixedWingSupport,
    });
  }

  return (
    getSavedVehicleWeightClass(
      input.tonnage,
      mappedUnitType,
      input.motionType,
    ) ?? getWeightClass(input.tonnage)
  );
}
