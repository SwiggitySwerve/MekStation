import {
  type ParsedRosterUnitSource,
  parseRosterUnitSource,
} from '@/types/campaign/RosterUnitSource';
import { parseUnitReference } from '@/types/unit/UnitIndex';

import {
  type AssignedDesignVerdict,
  type IAssignedDesignAdmissions,
  assignedDesignVerdictFor,
} from './assignedDesignVerdict';

export type CanonicalCombatCatalogSnapshot =
  | { readonly status: 'loading' }
  | {
      readonly status: 'ready';
      readonly unitRefs: ReadonlySet<string>;
      readonly customCombatRefs?: ReadonlySet<string>;
    }
  | { readonly status: 'unavailable'; readonly retryable: true };

const CUSTOM_COMBAT_REF_PREFIX = 'custom-';

export const UNAVAILABLE_CANONICAL_CATALOG: CanonicalCombatCatalogSnapshot = {
  status: 'unavailable',
  retryable: true,
};

export interface CanonicalAdmissionBlocker {
  readonly code: string;
  readonly message: string;
  readonly severity: 'blocker';
  readonly subjectId: string;
  readonly actionLabel?: string;
}

export type CanonicalAdmissionResult =
  | { readonly admitted: true }
  | { readonly admitted: false; readonly blocker: CanonicalAdmissionBlocker };

export function readyCanonicalCatalog(
  unitRefs: readonly string[],
  customCombatRefs?: readonly string[],
): CanonicalCombatCatalogSnapshot {
  return customCombatRefs === undefined
    ? { status: 'ready', unitRefs: new Set(unitRefs) }
    : {
        status: 'ready',
        unitRefs: new Set(unitRefs),
        customCombatRefs: new Set(customCombatRefs),
      };
}

export function snapshotFromUnitsApiPayload(
  payload: unknown,
): CanonicalCombatCatalogSnapshot {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return UNAVAILABLE_CANONICAL_CATALOG;
  }
  const record = payload as { success?: unknown; data?: unknown };
  return record.success === true && Array.isArray(record.data)
    ? snapshotFromIndexEntries(record.data)
    : UNAVAILABLE_CANONICAL_CATALOG;
}

export function snapshotFromNodeCatalogIndex(
  loadIndex: () => readonly { readonly id?: unknown }[],
): CanonicalCombatCatalogSnapshot {
  try {
    return snapshotFromIndexEntries(loadIndex());
  } catch {
    return UNAVAILABLE_CANONICAL_CATALOG;
  }
}

/**
 * Exact catalog admission for one roster unit. `assigned` is this exact
 * instance's stored-copy verdict (`assignedDesignVerdictFor`): a verified
 * copy stands in for a catalog listing that is gone, a refused read blocks,
 * and a pending read holds. It never relaxes loading, unavailable,
 * missing-ref or source-mismatch refusals.
 */
export function admitCanonicalExactReference(input: {
  readonly parsed: ParsedRosterUnitSource;
  readonly unitRef: string | undefined;
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  readonly unitId: string;
  readonly unitName: string;
  readonly assigned?: AssignedDesignVerdict;
}): CanonicalAdmissionResult {
  const { parsed, unitRef, catalog, unitId, unitName, assigned } = input;
  // oxfmt-ignore
  if (parsed.kind === 'invalid') return deny(unitId, 'roster_source_invalid', `${unitName} has an invalid roster source and cannot launch.`);
  // oxfmt-ignore
  if (assigned?.kind === 'refused') return deny(unitId, 'assigned_design_refused', `${unitName}'s assigned design could not be verified: ${assigned.message}`);
  if (parsed.source === 'custom') {
    if (
      catalog?.status === 'ready' &&
      isCustomCombatRef(unitRef) &&
      (catalog.customCombatRefs?.has(unitRef) || assigned?.kind === 'bound')
    ) {
      return { admitted: true };
    }
    // oxfmt-ignore
    if (catalog?.status === 'ready' && assigned?.kind === 'pending') return denyPending(unitId, unitName);
    // oxfmt-ignore
    return deny(unitId, 'roster_source_custom', `${unitName} is a saved custom design and cannot launch yet.`);
  }
  if (isCustomCombatRef(unitRef)) {
    // oxfmt-ignore
    return deny(unitId, 'source_ref_mismatch', `${unitName} has a custom catalog reference under a canonical source and cannot launch.`);
  }
  if (catalog !== undefined) {
    switch (catalog.status) {
      case 'loading':
        // oxfmt-ignore
        return deny(unitId, 'catalog_loading', 'Canonical catalog is still loading; retry launch when it is ready.', 'Retry catalog');
      case 'unavailable':
        // oxfmt-ignore
        return deny(unitId, 'catalog_unavailable', 'Canonical catalog is unavailable; retry launch after it reloads.', 'Retry catalog');
      case 'ready':
        break;
      default: {
        const exhaustive: never = catalog;
        return exhaustive;
      }
    }
  }
  // oxfmt-ignore
  if (!unitRef) return deny(unitId, 'unit_ref_unresolved', `${unitName} has no canonical record; recreate the campaign or edit the unit in Mech Bay before launch.`);
  if (
    catalog?.status === 'ready' &&
    !catalog.unitRefs.has(unitRef) &&
    assigned?.kind !== 'bound'
  ) {
    // oxfmt-ignore
    if (assigned?.kind === 'pending') return denyPending(unitId, unitName);
    // oxfmt-ignore
    return deny(unitId, 'canonical_ref_missing', `${unitName} does not match an exact canonical catalog reference.`);
  }
  return { admitted: true };
}

export function admitRosterUnitSource(input: {
  readonly unitSource?: unknown;
  readonly unitRef?: string;
  readonly sourceVersion?: number;
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  readonly unitId: string;
  readonly unitName: string;
  /** Stored-copy verdicts; used only for `campaignId`'s own instances. */
  readonly assignedDesigns?: IAssignedDesignAdmissions;
  readonly campaignId?: string;
}): CanonicalAdmissionResult {
  return admitCanonicalExactReference({
    parsed: parseRosterUnitSource(input.unitSource),
    unitRef: input.unitRef,
    catalog: input.catalog,
    unitId: input.unitId,
    unitName: input.unitName,
    assigned: assignedDesignVerdictFor(
      input.assignedDesigns,
      input.campaignId,
      {
        unitId: input.unitId,
        unitRef: input.unitRef,
        unitSource: input.unitSource,
        sourceVersion: input.sourceVersion,
      },
    ),
  });
}

export interface CampaignLaunchSnapshot {
  readonly campaignId: string;
  readonly matchId?: string;
  readonly revision?: number;
  readonly catalog: CanonicalCombatCatalogSnapshot;
  /** Stored-copy verdicts read for this launch's campaign. */
  readonly assignedDesigns?: IAssignedDesignAdmissions;
}

export interface CampaignLaunchSelectionUnit {
  readonly unitId: string;
  readonly unitName: string;
  readonly unitRef?: string;
  readonly unitSource?: unknown;
  readonly sourceVersion?: number;
}

export interface CampaignLaunchExpectedIdentity {
  readonly campaignId: string;
  readonly matchId?: string;
  readonly revision?: number;
}

/** The saved designs admitted to combat, or undefined when they cannot be read. */
export async function fetchCustomCombatRefs(
  fetchImpl: typeof fetch = fetch,
): Promise<ReadonlySet<string> | undefined> {
  try {
    const custom = await fetchImpl('/api/units/custom/combat-catalog');
    if (!custom.ok) return undefined;
    return parseCustomCombatRefsPayload(await custom.json());
  } catch {
    return undefined;
  }
}

export async function fetchCanonicalCatalogSnapshot(
  fetchImpl: typeof fetch = fetch,
): Promise<CanonicalCombatCatalogSnapshot> {
  try {
    const response = await fetchImpl('/api/units');
    const catalog = response.ok
      ? snapshotFromUnitsApiPayload(await response.json())
      : UNAVAILABLE_CANONICAL_CATALOG;
    if (catalog.status !== 'ready') return catalog;
    const customCombatRefs = await fetchCustomCombatRefs(fetchImpl);
    return customCombatRefs === undefined
      ? catalog
      : { ...catalog, customCombatRefs };
  } catch {
    return UNAVAILABLE_CANONICAL_CATALOG;
  }
}

export function admitCampaignLaunch(input: {
  readonly snapshot: CampaignLaunchSnapshot | undefined;
  readonly expected: CampaignLaunchExpectedIdentity;
  readonly selectedUnits: readonly CampaignLaunchSelectionUnit[];
}): CanonicalAdmissionResult {
  const { snapshot, expected, selectedUnits } = input;
  if (!snapshot) {
    // oxfmt-ignore
    return deny(expected.campaignId, 'catalog_unavailable', 'Canonical catalog is unavailable; retry launch after it reloads.', 'Retry catalog');
  }
  if (
    snapshot.campaignId !== expected.campaignId ||
    (expected.matchId !== undefined && snapshot.matchId !== expected.matchId)
  ) {
    // oxfmt-ignore
    return deny(expected.campaignId, 'snapshot_foreign', 'Campaign catalog snapshot does not match this campaign.');
  }
  if (
    expected.revision !== undefined &&
    snapshot.revision !== expected.revision
  ) {
    // oxfmt-ignore
    return deny(expected.campaignId, 'snapshot_stale', 'Campaign catalog snapshot revision is stale or mismatched.');
  }
  for (const unit of selectedUnits) {
    const admission = admitRosterUnitSource({
      ...unit,
      catalog: snapshot.catalog,
      assignedDesigns: snapshot.assignedDesigns,
      campaignId: snapshot.campaignId,
    });
    if (!admission.admitted) return admission;
  }
  return { admitted: true };
}

function isExactCustomCombatRef(id: string | undefined): id is string {
  return (
    typeof id === 'string' &&
    id.startsWith(CUSTOM_COMBAT_REF_PREFIX) &&
    id.length > CUSTOM_COMBAT_REF_PREFIX.length
  );
}

/** A saved design's combat reference: bare for a BattleMech, else `family:id`. */
function isCustomCombatRef(ref: unknown): ref is string {
  if (typeof ref !== 'string') return false;
  try {
    return isExactCustomCombatRef(parseUnitReference(ref).id);
  } catch {
    return false;
  }
}

function parseCustomCombatRefsPayload(
  payload: unknown,
): ReadonlySet<string> | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return undefined;
  }
  const refs = (payload as { customCombatRefs?: unknown }).customCombatRefs;
  if (!Array.isArray(refs) || !refs.every(isCustomCombatRef)) {
    return undefined;
  }
  return new Set(refs);
}

function snapshotFromIndexEntries(
  entries: readonly unknown[],
): CanonicalCombatCatalogSnapshot {
  const unitRefs = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return UNAVAILABLE_CANONICAL_CATALOG;
    }
    const id = (entry as { id?: unknown }).id;
    if (typeof id !== 'string' || id.length === 0) {
      return UNAVAILABLE_CANONICAL_CATALOG;
    }
    unitRefs.add(id);
  }
  return unitRefs.size === 0
    ? UNAVAILABLE_CANONICAL_CATALOG
    : { status: 'ready', unitRefs };
}

function denyPending(
  subjectId: string,
  unitName: string,
): CanonicalAdmissionResult {
  // oxfmt-ignore
  return deny(subjectId, 'assigned_design_pending', `${unitName}'s assigned design is still loading; retry launch when it is ready.`, 'Retry catalog');
}

function deny(
  subjectId: string,
  code: string,
  message: string,
  actionLabel?: string,
): CanonicalAdmissionResult {
  return {
    admitted: false,
    blocker: {
      code,
      message,
      severity: 'blocker',
      subjectId,
      ...(actionLabel ? { actionLabel } : {}),
    },
  };
}
