import {
  type ICampaignUnitConstruction,
  readCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { getNodeCanonicalUnitService } from '../units/NodeCanonicalUnitService';
import { setForceRepositoryCanonicalStatsResolver } from './ForceRepository';
import {
  type CalculatedUnitStats,
  type CanonicalUnitStatsResolver,
  type MissingUnitStats,
  calculateSavedDesignStats,
  missingUnitStats,
  resolveSavedDesignFamily,
  validateCalculatedStats,
} from './ForceRepository.helpers';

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
  if (assigned.unitSource === 'custom') {
    return calculateSavedDesignStats(unitId, parsedDesign, tonnage as number);
  }
  return validateCalculatedStats(unitId, {
    bv: calculateUnitBV(parsedDesign),
    tonnage: tonnage as number,
  });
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
  const entry = index.find((unit) => unit.id === reference.id);

  if (!entry) {
    return missingUnitStats(unitId);
  }

  const unit = catalog.getByIdSync(unitId);
  if (!unit) return missingUnitStats(unitId);

  return validateCalculatedStats(unitId, {
    bv: calculateUnitBV(unit),
    tonnage: entry.tonnage,
  });
};

export function installNodeCanonicalUnitStatsResolver(): void {
  assertServerRuntime();
  setForceRepositoryCanonicalStatsResolver(resolveNodeCanonicalUnitStats);
}
