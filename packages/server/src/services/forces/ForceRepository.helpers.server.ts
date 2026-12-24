import {
  type ICampaignUnitConstruction,
  readCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  ForceUnitBVCache,
  serializeValidatedPlainJson,
} from '@/services/forces/ForceRepository.bvCache.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getEquipmentDependencyRevision } from '@/utils/construction/equipmentBV/catalogLoader';

import { getNodeCanonicalUnitService } from '../units/NodeCanonicalUnitService';
import {
  type ForceRepository,
  getForceRepository,
  setForceRepositoryCanonicalStatsResolver,
} from './ForceRepository';
import {
  type CalculatedUnitStats,
  type CanonicalUnitStatsResolver,
  type MissingUnitStats,
  calculateSavedDesignStats,
  missingUnitStats,
  resolveSavedDesignFamily,
  validateCalculatedStats,
} from './ForceRepository.helpers';

const unitBVCache = new ForceUnitBVCache();
let installedRepository: ForceRepository | null = null;

function assertServerRuntime(): void {
  const isJestRuntime =
    typeof process !== 'undefined' &&
    (process.env.NODE_ENV === 'test' ||
      process.env.JEST_WORKER_ID !== undefined);

  if (typeof window !== 'undefined' && !isJestRuntime) {
    throw new Error(
      'ForceRepository.helpers.server is server-only and cannot be imported into a browser bundle.',
    );
  }
}

function isDesignRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameUnitIdentity(
  recordedRef: string,
  requested: { readonly id: string; readonly family?: UnitFamily },
): boolean {
  const recorded = parseUnitReference(recordedRef);
  return (
    unitFamilyKey(recorded.id, recorded.family) ===
    unitFamilyKey(requested.id, requested.family)
  );
}

function resolveAssignedTonnage(
  requestedFamily: UnitFamily,
  design: Record<string, unknown>,
): unknown {
  // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 TestInfantry.java:550-556:
  // Conventional Infantry carry no chassis <tonnage> tag (catalog index tonnage is 0).
  if (design.tonnage === undefined && requestedFamily === 'infantry') {
    return 0;
  }
  return design.tonnage;
}

function resolveAssignedUnitStats(
  unitId: string,
  reference: { readonly id: string; readonly family?: UnitFamily },
  link: { readonly campaignId: string; readonly rosterUnitId: string },
): CalculatedUnitStats | MissingUnitStats | null {
  let assigned: ICampaignUnitConstruction | null;
  let parsedDesign: unknown;
  try {
    assigned = readCampaignUnitConstruction(
      getSQLiteService().getDatabase(),
      link.campaignId,
      link.rosterUnitId,
    );
    // An unbound legacy slot keeps its ordinary library/catalog lookup.
    if (!assigned) return null;
    if (!sameUnitIdentity(assigned.unitRef, reference)) {
      return missingUnitStats(unitId);
    }
    parsedDesign = JSON.parse(assigned.data);
  } catch {
    return missingUnitStats(unitId);
  }

  if (!isDesignRecord(parsedDesign) || parsedDesign.id !== reference.id) {
    return missingUnitStats(unitId);
  }

  const requestedFamily: UnitFamily = reference.family ?? 'battlemechs';
  const designFamily = resolveSavedDesignFamily(parsedDesign);
  if (designFamily !== undefined && designFamily !== requestedFamily) {
    return missingUnitStats(unitId);
  }

  const tonnage = resolveAssignedTonnage(requestedFamily, parsedDesign);
  const scope = JSON.stringify([
    'assigned',
    assigned.unitSource,
    assigned.sourceVersion ?? null,
    requestedFamily,
    reference.id,
  ]);
  const equipmentRevision = getEquipmentDependencyRevision();
  const cachedBV = unitBVCache.getAssignedBV(scope, assigned.data);
  if (cachedBV !== undefined) {
    return validateCalculatedStats(unitId, {
      bv: cachedBV,
      tonnage: tonnage as number,
    });
  }
  const stats =
    assigned.unitSource === 'custom'
      ? calculateSavedDesignStats(unitId, parsedDesign, tonnage as number)
      : validateCalculatedStats(unitId, {
          bv: calculateUnitBV(parsedDesign),
          tonnage: tonnage as number,
        });
  unitBVCache.setAssignedBV(scope, assigned.data, stats.bv, equipmentRevision);
  return stats;
}

/**
 * Battle Value of units sent to a battle: a campaign unit as it is built, any
 * other by its design. A unit without a value adds nothing.
 */
export function fieldedBattleValue(
  campaignId: string,
  units: readonly {
    readonly unitRef: string;
    readonly rosterUnitId?: string;
  }[],
): number {
  return units.reduce((sum, { rosterUnitId, unitRef }) => {
    const stats =
      (rosterUnitId === undefined
        ? null
        : resolveNodeCanonicalUnitStats(unitRef, {
            campaignId,
            rosterUnitId,
          })) ?? resolveNodeCanonicalUnitStats(unitRef);
    return sum + (stats?.bv ?? 0);
  }, 0);
}

export const resolveNodeCanonicalUnitStats: CanonicalUnitStatsResolver = (
  unitId: string,
  link,
) => {
  assertServerRuntime();
  const reference = parseUnitReference(unitId);
  if (link) {
    return resolveAssignedUnitStats(unitId, reference, link);
  }
  const catalog = getNodeCanonicalUnitService();
  const requestedFamily: UnitFamily = reference.family ?? 'battlemechs';
  const index = catalog.getIndexSync({ family: requestedFamily });
  const entry =
    typeof catalog.getIndexEntrySync === 'function'
      ? catalog.getIndexEntrySync(unitId, {
          family: requestedFamily,
          rawIndex: index,
        })
      : index.find((unit) => unit.id === reference.id);

  if (!entry) {
    return missingUnitStats(unitId);
  }

  const unit = catalog.getByIdSync(unitId);
  if (!unit) return missingUnitStats(unitId);

  const serializedUnit = serializeValidatedPlainJson(unit);
  if (serializedUnit === null) {
    return validateCalculatedStats(unitId, {
      bv: calculateUnitBV(unit),
      tonnage: entry.tonnage,
    });
  }

  const scope = JSON.stringify(['catalog', requestedFamily, reference.id]);
  const equipmentRevision = getEquipmentDependencyRevision();
  const cachedBV = unitBVCache.getCatalogBV(
    catalog,
    requestedFamily,
    index,
    scope,
    serializedUnit,
  );
  if (cachedBV !== undefined) {
    return validateCalculatedStats(unitId, {
      bv: cachedBV,
      tonnage: entry.tonnage,
    });
  }

  const stats = validateCalculatedStats(unitId, {
    bv: calculateUnitBV(unit),
    tonnage: entry.tonnage,
  });
  unitBVCache.setCatalogBV(
    catalog,
    requestedFamily,
    index,
    scope,
    serializedUnit,
    stats.bv,
    equipmentRevision,
  );
  return stats;
};

export function installNodeCanonicalUnitStatsResolver(): void {
  assertServerRuntime();
  const repository = getForceRepository();
  if (installedRepository !== repository) {
    unitBVCache.clear();
    installedRepository = repository;
  }
  setForceRepositoryCanonicalStatsResolver(resolveNodeCanonicalUnitStats);
}
