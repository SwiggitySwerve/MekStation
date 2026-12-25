import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';

import {
  type ICampaignUnitConstruction,
  readCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  serializeValidatedPlainJson,
  unitBVCache,
} from '@/services/forces/ForceRepository.bvCache.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { resolveDesignFamily } from '@/services/units/designFamily';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { getVersionRepository } from '@/services/units/VersionRepository';
import {
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getEquipmentDependencyRevision } from '@/utils/construction/equipmentBV/catalogLoader';
import { hashState } from '@/utils/events/hashUtils';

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
  calculateUnitStats,
  missingUnitStats,
  readSavedDesigns,
  validateCalculatedStats,
} from './ForceRepository.helpers';

let installedRepository: ForceRepository | null = null;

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
  const designFamily = resolveDesignFamily(parsedDesign);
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
  const cachedBV = unitBVCache.getDesignBV(scope, assigned.data);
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
  unitBVCache.setDesignBV(scope, assigned.data, stats.bv, equipmentRevision);
  return stats;
}

/** One unit sent to a battle, and which copy of its design it fights as. */
interface IFieldedUnit {
  readonly unitRef: string;
  /** The campaign's own copy counts, where it holds one. */
  readonly rosterUnitId?: string;
  /** The library version it goes to battle with; the last one saved if absent. */
  readonly libraryVersion?: number;
  /**
   * The design a finished battle recorded, null when it recorded none. The
   * library then counts only while it still holds that design.
   */
  readonly launchedAs?: CustomCombatSnapshot | null;
}

/** The library's copy of the design this unit fights as; none when it is gone. */
function fieldedDesign({
  unitRef,
  libraryVersion,
  launchedAs,
}: IFieldedUnit): ReturnType<typeof readSavedDesigns> {
  const designs = readSavedDesigns([unitRef]);
  const [design] = designs.values();
  if (!design) return designs;
  if (
    launchedAs !== undefined &&
    hashState(launchedAs) !==
      hashState(readServerCustomCombatDefinition(unitRef))
  )
    return new Map();
  if (libraryVersion === undefined) return designs;
  const version = getVersionRepository().getVersion(design.id, libraryVersion);
  return version
    ? new Map([[design.id, { ...design, data: version.data }]])
    : new Map();
}

/**
 * Battle Value of units sent to a battle: a campaign unit as it is built, any
 * other by its design. Throws for a unit that cannot be found or measured.
 */
export function fieldedBattleValue(
  campaignId: string,
  units: readonly IFieldedUnit[],
): number {
  return units.reduce((sum, unit) => {
    const { rosterUnitId, unitRef } = unit;
    const stats =
      (rosterUnitId === undefined
        ? null
        : resolveNodeCanonicalUnitStats(unitRef, {
            campaignId,
            rosterUnitId,
          })) ??
      calculateUnitStats(
        unitRef,
        { canonicalUnitStatsResolver: resolveNodeCanonicalUnitStats },
        fieldedDesign(unit),
      );
    if ('missingUnit' in stats)
      throw new Error(`No Battle Value for unit ${unitRef}`);
    return sum + stats.bv;
  }, 0);
}

export const resolveNodeCanonicalUnitStats: CanonicalUnitStatsResolver = (
  unitId: string,
  link,
) => {
  const reference = parseUnitReference(unitId);
  if (link) {
    return resolveAssignedUnitStats(unitId, reference, link);
  }
  const catalog = getNodeCanonicalUnitService();
  const requestedFamily: UnitFamily = reference.family ?? 'battlemechs';
  const index = catalog.getIndexSync({ family: requestedFamily });
  const entry = catalog.getIndexEntrySync(unitId, {
    family: requestedFamily,
    rawIndex: index,
  });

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
  const repository = getForceRepository();
  if (installedRepository !== repository) {
    unitBVCache.clear();
    installedRepository = repository;
  }
  setForceRepositoryCanonicalStatsResolver(resolveNodeCanonicalUnitStats);
}
