/**
 * Browser-safe Assigned Unit Reference & Full-Unit Lookup
 *
 * Browser-safe lookup owner for resolving assigned campaign snapshots, saved
 * custom designs, and canonical units with strict family and duplicate-ID
 * isolation.
 *
 * The 5 pure reference normalization, assigned-set, identity equality, and
 * non-negative stat helpers live in the neutral dependency-free owner
 * `@/types/unit/UnitReference` and are re-exported here for source
 * compatibility.
 *
 * Server-free: never imports SQLite, `fs`, `NodeCanonicalUnitService`, or
 * server repositories.
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';
import type { IAssignment } from '@/types/force';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import {
  type IFullUnit,
  getCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import {
  formatUnitReference,
  isUnitFamily,
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';

export {
  buildNormalizedUnitReferenceSet,
  isUnitReferenceAssigned,
  normalizeUnitReferenceSafe,
  sameNormalizedUnitIdentity,
  toKnownNonNegativeStat,
} from '@/types/unit/UnitReference';

export type CampaignDesignReader = (
  unit: AssignedDesignUnit,
) => AssignedDesignResult | Promise<AssignedDesignResult>;

export interface IBrowserForceUnitLookupOptions {
  readonly preloadedUnits?: ReadonlyMap<string, IFullUnit>;
  readonly campaignId?: string | null;
  readonly campaignRoster?: readonly AssignedDesignUnit[] | null;
  readonly readCampaignDesign?: CampaignDesignReader;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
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

/**
 * Resolve a design payload's unit family using explicit `family` and/or
 * `unitType`. Throws on invalid `family` values or conflicting `(family,
 * unitType)` metadata so callers fail closed.
 */
export function resolveBrowserDesignFamily(
  design: Record<string, unknown>,
): UnitFamily | undefined {
  let explicitFamily: UnitFamily | undefined;
  if (Object.hasOwn(design, 'family') && design.family !== undefined) {
    if (!isUnitFamily(design.family)) {
      throw new Error(`Invalid unit family: ${String(design.family)}`);
    }
    explicitFamily = design.family;
  }

  const rawUnitType = design.unitType;
  const hasPayloadUnitType =
    typeof rawUnitType === 'string' && rawUnitType.trim().length > 0;
  const unitTypeFamily = familyForUnitType(rawUnitType);

  if (
    explicitFamily !== undefined &&
    unitTypeFamily !== undefined &&
    explicitFamily !== unitTypeFamily
  ) {
    throw new Error(
      `Unit family "${explicitFamily}" conflicts with unitType "${String(rawUnitType)}" (${unitTypeFamily})`,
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
  return 'battlemechs';
}

/**
 * Confirm that a loaded design object belongs to `(requestedId, requestedFamily)`
 * with no conflicting family metadata.
 */
export function matchesRequestedDesignFamily(
  design: unknown,
  requestedId: string,
  requestedFamily: UnitFamily,
): design is IFullUnit {
  if (!isRecord(design)) {
    return false;
  }
  if (
    design.id !== undefined &&
    (typeof design.id !== 'string' || design.id !== requestedId)
  ) {
    return false;
  }
  try {
    return resolveBrowserDesignFamily(design) === requestedFamily;
  } catch {
    return false;
  }
}

function normalizeLoadedUnit(
  design: Record<string, unknown>,
  bareId: string,
): IFullUnit {
  const hasId = typeof design.id === 'string' && design.id.trim().length > 0;
  return (hasId ? design : { ...design, id: bareId }) as unknown as IFullUnit;
}

async function loadCanonicalUnitForFamily(
  canonicalRef: string,
  bareId: string,
  requestedFamily: UnitFamily,
): Promise<IFullUnit | null> {
  try {
    const unit = await getCanonicalUnitService().getById(canonicalRef, {
      family: requestedFamily,
    });
    if (!unit || !matchesRequestedDesignFamily(unit, bareId, requestedFamily)) {
      return null;
    }
    return normalizeLoadedUnit(unit, bareId);
  } catch {
    return null;
  }
}

async function loadCustomUnitForFamily(
  bareId: string,
  requestedFamily: UnitFamily,
): Promise<IFullUnit | null> {
  try {
    const unit = await customUnitApiService.getById(bareId);
    if (!unit || !matchesRequestedDesignFamily(unit, bareId, requestedFamily)) {
      return null;
    }
    return normalizeLoadedUnit(unit, bareId);
  } catch {
    return null;
  }
}

async function loadCustomVersionForFamily(
  bareId: string,
  version: number,
  requestedFamily: UnitFamily,
): Promise<IFullUnit | null> {
  if (!isSavedDesignVersion(version)) {
    return null;
  }
  try {
    const saved = await customUnitApiService.getVersion(bareId, version);
    if (
      !saved ||
      saved.version !== version ||
      !matchesRequestedDesignFamily(saved.data, bareId, requestedFamily)
    ) {
      return null;
    }
    return normalizeLoadedUnit(saved.data, bareId);
  } catch {
    return null;
  }
}

async function resolveAssignedCampaignUnit(
  assignment: Pick<IAssignment, 'unitId' | 'rosterUnitId' | 'campaignId'>,
  canonicalRef: string,
  bareId: string,
  requestedFamily: UnitFamily,
  options: IBrowserForceUnitLookupOptions,
): Promise<IFullUnit | null> {
  const slotCampaignId = nonEmptyString(assignment.campaignId);
  const callerCampaignId = nonEmptyString(options.campaignId);
  if (
    slotCampaignId !== null &&
    callerCampaignId !== null &&
    slotCampaignId !== callerCampaignId
  ) {
    return null;
  }
  const effectiveCampaignId = slotCampaignId ?? callerCampaignId;
  const roster = options.campaignRoster;
  if (!roster || !assignment.rosterUnitId) {
    return null;
  }

  const matches = roster.filter(
    (unit) => unit.unitId === assignment.rosterUnitId,
  );
  if (matches.length !== 1) {
    return null;
  }
  const rosterUnit = matches[0];
  if (
    !rosterUnit.unitRef ||
    !sameNormalizedUnitIdentity(rosterUnit.unitRef, canonicalRef) ||
    !refMatchesRecordedSource(rosterUnit.unitRef, rosterUnit.unitSource)
  ) {
    return null;
  }

  const parsedSource = parseRosterUnitSource(rosterUnit.unitSource);
  if (parsedSource.kind === 'invalid') {
    return null;
  }

  const readDesign: CampaignDesignReader | null =
    options.readCampaignDesign ??
    (effectiveCampaignId
      ? (unit) => fetchAssignedDesign(effectiveCampaignId, unit)
      : null);
  if (!readDesign) {
    return null;
  }

  let saved: AssignedDesignResult;
  try {
    saved = await readDesign(rosterUnit);
  } catch {
    return null;
  }

  if (saved.kind === 'refused') {
    return null;
  }

  if (saved.kind === 'bound') {
    if (saved.unitSource !== parsedSource.source) {
      return null;
    }
    try {
      if (
        !matchesAssignedConstruction(
          canonicalRef,
          saved.unitSource,
          saved.design,
          requestedFamily,
        )
      ) {
        return null;
      }
    } catch {
      return null;
    }
    if (!matchesRequestedDesignFamily(saved.design, bareId, requestedFamily)) {
      return null;
    }
    return normalizeLoadedUnit(saved.design, bareId);
  }

  // Explicit `kind: 'unbound'` legacy slot: fall back strictly to recorded source.
  if (parsedSource.source === 'custom') {
    if (rosterUnit.sourceVersion !== undefined) {
      return loadCustomVersionForFamily(
        bareId,
        rosterUnit.sourceVersion,
        requestedFamily,
      );
    }
    return loadCustomUnitForFamily(bareId, requestedFamily);
  }
  return loadCanonicalUnitForFamily(canonicalRef, bareId, requestedFamily);
}

/**
 * Resolve one force assignment's full unit record in browser-safe code,
 * honoring preloaded fixtures, immutable campaign assigned snapshots, custom
 * designs across all families, canonical catalogs, aliases, and strict
 * duplicate-ID / per-slot error isolation.
 */
export async function resolveBrowserForceUnit(
  assignment: Pick<IAssignment, 'unitId' | 'rosterUnitId' | 'campaignId'>,
  options: IBrowserForceUnitLookupOptions = {},
): Promise<IFullUnit | null> {
  const rawUnitId = assignment.unitId;
  if (typeof rawUnitId !== 'string' || rawUnitId.trim().length === 0) {
    return null;
  }

  let bareId: string;
  let requestedFamily: UnitFamily;
  let canonicalRef: string;
  try {
    const parsed = parseUnitReference(rawUnitId);
    if (parsed.id.trim().length === 0) {
      return null;
    }
    bareId = parsed.id;
    requestedFamily = parsed.family ?? 'battlemechs';
    canonicalRef = formatUnitReference(parsed.id, parsed.family);
  } catch {
    return null;
  }

  if (options.preloadedUnits) {
    const preloaded =
      options.preloadedUnits.get(rawUnitId) ??
      options.preloadedUnits.get(canonicalRef) ??
      (requestedFamily === 'battlemechs'
        ? options.preloadedUnits.get(unitFamilyKey(bareId, 'battlemechs'))
        : undefined);
    if (
      !preloaded ||
      !matchesRequestedDesignFamily(preloaded, bareId, requestedFamily)
    ) {
      return null;
    }
    return normalizeLoadedUnit(preloaded, bareId);
  }

  const hasRosterLink = nonEmptyString(assignment.rosterUnitId) !== null;
  const hasCampaignContext =
    options.campaignRoster !== undefined ||
    options.readCampaignDesign !== undefined ||
    nonEmptyString(assignment.campaignId) !== null ||
    nonEmptyString(options.campaignId) !== null;

  if (hasRosterLink && hasCampaignContext) {
    return resolveAssignedCampaignUnit(
      assignment,
      canonicalRef,
      bareId,
      requestedFamily,
      options,
    );
  }

  if (isCustomCombatReference(canonicalRef)) {
    return loadCustomUnitForFamily(bareId, requestedFamily);
  }

  const canonical = await loadCanonicalUnitForFamily(
    canonicalRef,
    bareId,
    requestedFamily,
  );
  if (canonical) {
    return canonical;
  }
  return loadCustomUnitForFamily(bareId, requestedFamily);
}
