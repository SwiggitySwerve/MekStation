import type { IAssignment, IForceStats } from '@/types/force';

import { unitBVCache } from '@/services/forces/ForceRepository.bvCache.server';
import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import {
  isUnitFamily,
  parseUnitReference,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { calculateUnitBV as calculateBV } from '@/utils/construction/bvAdapter';
import { getEquipmentDependencyRevision } from '@/utils/construction/equipmentBV/catalogLoader';

import { getSQLiteService } from '../persistence/SQLiteService';

export interface ForceRow {
  id: string;
  name: string;
  force_type: string;
  status: string;
  affiliation: string | null;
  parent_id: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssignmentRow {
  id: string;
  force_id: string;
  pilot_id: string | null;
  unit_id: string | null;
  position: string;
  slot: number;
  notes: string | null;
  /** Absent on rows read before the column existed. */
  roster_unit_id?: string | null;
  campaign_id?: string | null;
}

export interface CalculatedUnitStats {
  readonly bv: number;
  readonly tonnage: number;
}

export type MissingUnitStats = {
  readonly missingUnit: NonNullable<IForceStats['missingUnits']>[number];
  readonly bv?: never;
  readonly tonnage?: never;
};

export function missingUnitStats(unitId: string): MissingUnitStats {
  const reference = parseUnitReference(unitId);
  return {
    missingUnit: {
      family: reference.family ?? ('battlemechs' as const),
      id: reference.id,
    },
  };
}

export type CanonicalUnitStatsResolver = (
  unitId: string,
  link?: { campaignId: string; rosterUnitId: string },
) => CalculatedUnitStats | MissingUnitStats | null | undefined;

export interface ForceStatsResolutionOptions {
  readonly canonicalUnitStatsResolver?: CanonicalUnitStatsResolver;
}

export function calculateStats(
  assignments: IAssignment[],
  options: ForceStatsResolutionOptions = {},
  statsOf = (unitId: string): CalculatedUnitStats | MissingUnitStats =>
    calculateUnitStats(unitId, options),
): IForceStats {
  const assignedPilots = assignments.filter((a) => a.pilotId !== null).length;
  const assignedUnits = assignments.filter((a) => a.unitId !== null).length;
  const emptySlots = assignments.filter(
    (a) => a.pilotId === null && a.unitId === null,
  ).length;

  let totalBV = 0;
  let highestBV = 0;
  let totalTonnage = 0;
  const missingUnits: NonNullable<IForceStats['missingUnits']>[number][] = [];
  for (const assignment of assignments) {
    if (assignment.unitId) {
      const { campaignId, rosterUnitId, unitId } = assignment;
      const assigned =
        campaignId && rosterUnitId
          ? options.canonicalUnitStatsResolver?.(unitId, {
              campaignId,
              rosterUnitId,
            })
          : undefined;
      const unitStats = assigned ?? statsOf(unitId);
      if ('missingUnit' in unitStats) {
        missingUnits.push(unitStats.missingUnit);
        continue;
      }
      const validated = validateCalculatedStats(unitId, unitStats);
      totalBV += validated.bv;
      highestBV = Math.max(highestBV, validated.bv);
      totalTonnage += validated.tonnage;
    }
  }

  return {
    complete: missingUnits.length === 0,
    missingUnits,
    totalBV,
    highestBV,
    totalTonnage,
    assignedPilots,
    assignedUnits,
    emptySlots,
    averageSkill: null,
  };
}

export function calculateUnitBV(
  unitId: string,
  options: ForceStatsResolutionOptions = {},
): number {
  const stats = calculateUnitStats(unitId, options);
  if ('missingUnit' in stats)
    throw new Error(
      `Unit not found: (${stats.missingUnit.family}, ${stats.missingUnit.id})`,
    );
  return stats.bv;
}

export function calculateUnitStats(
  unitId: string,
  options: ForceStatsResolutionOptions = {},
  savedDesigns = readSavedDesigns([unitId]),
): CalculatedUnitStats | MissingUnitStats {
  return (
    calculateCustomUnitStats(unitId, savedDesigns) ??
    calculateCanonicalUnitStats(unitId, options.canonicalUnitStatsResolver) ??
    missingUnitStats(unitId)
  );
}

function requireValidBV(bv: unknown, unitId: string): number {
  // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 BVCalculator.java:232-239:
  // legitimate zero BV (e.g. destroyed carcass) is distinct from unavailable/non-finite BV.
  if (typeof bv !== 'number' || !Number.isFinite(bv) || bv < 0) {
    throw new Error(`Unavailable BV for unit ${unitId}: ${String(bv)}`);
  }
  return bv === 0 ? 0 : bv;
}

function requireValidTonnage(tonnage: unknown, unitId: string): number {
  if (typeof tonnage !== 'number' || !Number.isFinite(tonnage) || tonnage < 0) {
    throw new Error(`Invalid tonnage for unit ${unitId}: ${String(tonnage)}`);
  }
  return tonnage === 0 ? 0 : tonnage;
}

export function validateCalculatedStats(
  unitId: string,
  stats: CalculatedUnitStats,
): CalculatedUnitStats {
  return {
    bv: requireValidBV(stats.bv, unitId),
    tonnage: requireValidTonnage(stats.tonnage, unitId),
  };
}

function familyForUnitType(unitType: unknown): UnitFamily | undefined {
  if (typeof unitType !== 'string' || unitType.trim().length === 0) {
    return undefined;
  }
  const canonicalFamily = getFamilyForUnitType(unitType);
  if (canonicalFamily) {
    return canonicalFamily;
  }
  if (isMechUnit({ unitType }) || unitType === 'Biped' || unitType === 'Quad') {
    return 'battlemechs';
  }
  return undefined;
}

export function resolveSavedDesignFamily(
  unitData: Record<string, unknown>,
  rowUnitType?: unknown,
): UnitFamily | undefined {
  let explicitFamily: UnitFamily | undefined;
  if (Object.hasOwn(unitData, 'family') && unitData.family !== undefined) {
    if (!isUnitFamily(unitData.family)) {
      throw new Error(`Invalid saved unit family: ${String(unitData.family)}`);
    }
    explicitFamily = unitData.family;
  }

  const rawUnitType = unitData.unitType;
  const hasPayloadUnitType =
    typeof rawUnitType === 'string' && rawUnitType.trim().length > 0;
  const unitTypeFamily = familyForUnitType(rawUnitType);

  if (
    explicitFamily !== undefined &&
    unitTypeFamily !== undefined &&
    explicitFamily !== unitTypeFamily
  ) {
    throw new Error(
      `Saved unit family "${explicitFamily}" conflicts with unitType "${String(rawUnitType)}" (${unitTypeFamily})`,
    );
  }

  if (explicitFamily !== undefined) {
    return explicitFamily;
  }
  if (unitTypeFamily !== undefined) {
    return unitTypeFamily;
  }
  if (hasPayloadUnitType) {
    return undefined;
  }
  return familyForUnitType(rowUnitType) ?? 'battlemechs';
}

function savedUnitError(unitId: string, error: unknown): Error {
  return new Error(
    `Cannot calculate BV for saved unit ${unitId}: ${error instanceof Error ? error.message : String(error)}`,
  );
}

interface SavedDesignRow {
  readonly id: string;
  readonly data: string;
  readonly tonnage: number;
  readonly unit_type?: string | null;
}

/** The saved designs among these units, by id; none when they cannot be read. */
export function readSavedDesigns(
  unitIds: readonly string[],
): ReadonlyMap<string, SavedDesignRow> {
  if (unitIds.length === 0) return new Map();
  try {
    const rows = getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT id, data, tonnage, unit_type FROM custom_units
         WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .all(
        JSON.stringify(unitIds.map((unitId) => parseUnitReference(unitId).id)),
      ) as SavedDesignRow[];
    return new Map(rows.map((row) => [row.id, row]));
  } catch {
    return new Map();
  }
}

function calculateCustomUnitStats(
  unitId: string,
  savedDesigns: ReadonlyMap<string, SavedDesignRow>,
): CalculatedUnitStats | null {
  const reference = parseUnitReference(unitId);
  const requestedFamily: UnitFamily = reference.family ?? 'battlemechs';
  const customUnit = savedDesigns.get(reference.id);
  if (!customUnit) return null;

  // The row is read for every answer and its exact content is part of the key, so
  // any write, by any code path or process, is worked out again.
  const scope = JSON.stringify([
    'saved',
    requestedFamily,
    reference.id,
    customUnit.unit_type ?? null,
  ]);
  const equipmentRevision = getEquipmentDependencyRevision();
  const cachedBV = unitBVCache.getDesignBV(scope, customUnit.data);

  if (cachedBV !== undefined) {
    try {
      return validateCalculatedStats(unitId, {
        bv: cachedBV,
        tonnage: customUnit.tonnage,
      });
    } catch (error) {
      throw savedUnitError(unitId, error);
    }
  }

  let unitData: unknown;
  try {
    unitData = JSON.parse(customUnit.data);
  } catch (error) {
    const rowFamily = familyForUnitType(customUnit.unit_type);
    if (rowFamily !== undefined && rowFamily !== requestedFamily) {
      return null;
    }
    throw savedUnitError(unitId, error);
  }

  try {
    if (
      typeof unitData === 'object' &&
      unitData !== null &&
      !Array.isArray(unitData)
    ) {
      const savedFamily = resolveSavedDesignFamily(
        unitData as Record<string, unknown>,
        customUnit.unit_type,
      );
      if (savedFamily !== undefined && savedFamily !== requestedFamily) {
        return null;
      }
    }
    const stats = calculateSavedDesignStats(
      unitId,
      unitData,
      customUnit.tonnage,
    );
    unitBVCache.setDesignBV(
      scope,
      customUnit.data,
      stats.bv,
      equipmentRevision,
    );
    return stats;
  } catch (error) {
    throw savedUnitError(unitId, error);
  }
}

/**
 * Compute stats for a saved design across all seven unit families via the
 * single live BV owner (`bvAdapter.calculateUnitBV`; MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * `BVCalculator.java:103-120,190-194,232-242`). Never falls back to committed
 * BV or substitutes zero when calculation fails.
 */
export function calculateSavedDesignStats(
  unitId: string,
  unitData: unknown,
  tonnage: number,
): CalculatedUnitStats {
  const reference = parseUnitReference(unitId);
  const requestedFamily: UnitFamily = reference.family ?? 'battlemechs';
  if (
    typeof unitData !== 'object' ||
    unitData === null ||
    Array.isArray(unitData)
  ) {
    throw new Error('Saved unit payload must be a JSON object');
  }
  const record = unitData as Record<string, unknown>;
  const savedFamily = resolveSavedDesignFamily(record);
  if (savedFamily !== undefined && savedFamily !== requestedFamily) {
    throw new Error(
      `Saved unit family mismatch for ${unitId}: expected ${requestedFamily}, got ${savedFamily}`,
    );
  }
  const hasNonEmptyId =
    typeof record.id === 'string' && record.id.trim().length > 0;
  const bvSource =
    requestedFamily !== 'battlemechs' && !hasNonEmptyId
      ? { ...record, id: reference.id }
      : record;
  return validateCalculatedStats(unitId, {
    bv: calculateBV(bvSource),
    tonnage,
  });
}

function calculateCanonicalUnitStats(
  unitId: string,
  resolver: CanonicalUnitStatsResolver | undefined,
): CalculatedUnitStats | MissingUnitStats | null {
  if (!resolver) {
    return null;
  }
  const resolved = resolver(unitId);
  if (!resolved) {
    return null;
  }
  if ('missingUnit' in resolved) {
    return resolved;
  }
  return validateCalculatedStats(unitId, resolved);
}

export function wouldCreateCycle(
  forceId: string,
  newParentId: string,
): boolean {
  const db = getSQLiteService().getDatabase();
  let currentId: string | null = newParentId;

  while (currentId) {
    if (currentId === forceId) {
      return true;
    }
    const parent = db
      .prepare('SELECT parent_id FROM forces WHERE id = ?')
      .get(currentId) as { parent_id: string | null } | undefined;
    currentId = parent?.parent_id ?? null;
  }

  return false;
}
