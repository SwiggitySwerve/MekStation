import type Database from 'better-sqlite3';

import type { IRefitOrder } from '@/types/campaign/Refit';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { isOpenRefitOrder } from '@/lib/campaign/refit/refitPipeline';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

import {
  deleteCampaignUnitConstruction,
  keepReplacedConstruction,
  matchesAssignment,
  readCampaignUnitConstruction,
  writeCampaignUnitConstruction,
} from './CampaignUnitConstructionStore';
import { resolveAssignedConstruction } from './resolveAssignedConstruction';

export class CampaignAssignmentError extends Error {}

/** Check the incoming identity before constructing a journal snapshot. */
export function validateAssignmentClaims(record: SerializedCampaign): void {
  const roster = record.body.rosterProjection;
  if (roster === undefined) return;
  if (
    !Array.isArray(roster?.units) ||
    (roster.units.length && roster.campaignId !== record.campaignId)
  )
    throw new CampaignAssignmentError('Roster does not match this campaign.');
  const seen = new Set<string>();
  for (const unit of roster.units) {
    if (typeof unit?.unitId !== 'string' || !unit.unitId.trim())
      throw new CampaignAssignmentError(
        'A roster unit has no usable identity.',
      );
    if (seen.has(unit.unitId))
      throw new CampaignAssignmentError(
        `Duplicate roster unit ${unit.unitId}.`,
      );
    seen.add(unit.unitId);
    if (
      unit.unitRef !== undefined &&
      (typeof unit.unitRef !== 'string' || !unit.unitRef.trim())
    )
      throw new CampaignAssignmentError(
        `Invalid design reference for ${unit.unitId}.`,
      );
    if ('data' in unit || 'customUnitDefinition' in unit)
      throw new CampaignAssignmentError(
        `Roster unit ${unit.unitId} must reference a design without embedding its data.`,
      );
  }
}

/** A later save of an old roster cannot establish what its original catalog contained. */
function priorAssignments(db: Database.Database, campaignId: string) {
  const previous = db
    .prepare('SELECT payload FROM campaigns WHERE id = ?')
    .get(campaignId) as { payload: string } | undefined;
  try {
    const record: SerializedCampaign | undefined =
      previous && JSON.parse(previous.payload);
    return new Map(
      record?.body.rosterProjection?.units.map((unit) => [unit.unitId, unit]),
    );
  } catch {
    // A version-checked PUT may repair a damaged envelope. Without the
    // previous roster we cannot tell which unbound units are new.
    return null;
  }
}

/** Where a refit order's design waits until the unit takes it. */
const heldRefitId = (order: IRefitOrder): string => `refit:${order.id}`;

/**
 * Copy the design of every open refit, so that editing or deleting it in the
 * library cannot stop the refit from finishing.
 */
function holdRefitDesigns(
  db: Database.Database,
  campaignId: string,
  orders: readonly IRefitOrder[],
): void {
  for (const order of orders) {
    if (!order.targetDesign || !isOpenRefitOrder(order)) continue;
    const { unitRef, sourceVersion } = order.targetDesign;
    const unitId = heldRefitId(order);
    if (readCampaignUnitConstruction(db, campaignId, unitId)) continue;
    const held = {
      unitRef,
      unitSource: 'custom',
      sourceVersion,
    } as const;
    const data = resolveAssignedConstruction(db, held);
    if (!data)
      throw new CampaignAssignmentError(
        `Refit design ${unitRef} version ${sourceVersion} is unavailable for ${order.unitId}.`,
      );
    writeCampaignUnitConstruction(db, { campaignId, unitId, ...held, data });
  }
}

/**
 * Give each refitted unit the copy held for its finished order, and drop the
 * copies no open order needs. An order that opened and finished between two
 * saves was never held; its design is read from the library.
 */
function deliverRefitDesigns(
  db: Database.Database,
  { campaignId, body }: SerializedCampaign,
): void {
  const units = body.rosterProjection?.units ?? [];
  for (const order of body.refitOrders ?? []) {
    if (!order.targetDesign || isOpenRefitOrder(order)) continue;
    const unit = units.find((entry) => entry.unitId === order.unitId);
    const identity = {
      unitId: order.unitId,
      unitRef: order.targetDesign.unitRef,
      unitSource: 'custom',
      sourceVersion: order.targetDesign.sourceVersion,
    } as const;
    const heldId = heldRefitId(order);
    const existing = readCampaignUnitConstruction(db, campaignId, order.unitId);
    if (
      order.status === 'completed' &&
      unit &&
      matchesAssignment({ campaignId, data: '', ...identity }, unit) &&
      !(existing && matchesAssignment(existing, unit))
    ) {
      const data =
        readCampaignUnitConstruction(db, campaignId, heldId)?.data ??
        resolveAssignedConstruction(db, identity);
      if (!data)
        throw new CampaignAssignmentError(
          `Refit design ${identity.unitRef} version ${identity.sourceVersion} is unavailable for ${order.unitId}.`,
        );
      if (existing) keepReplacedConstruction(db, existing);
      deleteCampaignUnitConstruction(db, campaignId, order.unitId);
      writeCampaignUnitConstruction(db, { campaignId, ...identity, data });
    }
    deleteCampaignUnitConstruction(db, campaignId, heldId);
  }
}

/** Called inside the source campaign's transaction, before replacing its previous row. */
export function captureAssignedConstructions(
  db: Database.Database,
  record: SerializedCampaign,
): void {
  const units = record.body.rosterProjection?.units;
  if (!units?.length) return;
  const { campaignId } = record;
  holdRefitDesigns(db, campaignId, record.body.refitOrders ?? []);
  deliverRefitDesigns(db, record);
  // Bound designs are checked against their own stored evidence. Only a
  // missing copy needs the previous roster to distinguish a new assignment.
  let prior: ReturnType<typeof priorAssignments> | undefined;
  for (const unit of units) {
    const { unitId, unitRef } = unit;
    const source = parseRosterUnitSource(unit.unitSource);
    if (source.kind === 'invalid')
      throw new CampaignAssignmentError(`Invalid design source for ${unitId}.`);
    const unitSource = source.source;
    const sourceVersion =
      unitSource === 'custom' ? unit.sourceVersion : undefined;
    const existing = readCampaignUnitConstruction(db, campaignId, unitId);
    if (existing) {
      if (!matchesAssignment(existing, unit))
        throw new CampaignAssignmentError(
          `Roster unit ${unitId} cannot change its assigned design.`,
        );
      continue;
    }
    if (prior === undefined) prior = priorAssignments(db, campaignId);
    if (!prior) {
      if (unitRef)
        throw new CampaignAssignmentError(
          `The damaged campaign cannot verify the prior assignment for ${unitId}. The roster alone cannot restore it. Recover the server record from an intact campaign backup if available.`,
        );
      continue;
    }
    const previous = prior.get(unitId);
    if (
      previous &&
      previous.unitRef === unitRef &&
      (previous.unitSource ?? 'canonical') === unitSource &&
      (unitSource === 'canonical' || previous.sourceVersion === sourceVersion)
    )
      continue;
    // The prior-identity check above preserves historical records as unbound.
    // A new custom reference needs evidence even when sent outside the wizard.
    if (!unitRef) continue;
    if (unitSource === 'custom' && sourceVersion === undefined)
      throw new CampaignAssignmentError(
        `Assigned design ${unitRef} needs a saved version for ${unitId}.`,
      );
    const data = resolveAssignedConstruction(db, unit);
    if (!data) {
      // Legacy rosters may name a missing catalog entry. Leave it unresolved
      // for admission. New wizard entries always carry a source version.
      if (unitSource === 'canonical' && unit.sourceVersion === undefined)
        continue;
      const revision =
        sourceVersion === undefined ? '' : ` version ${sourceVersion}`;
      throw new CampaignAssignmentError(
        `Assigned design ${unitRef}${revision} is unavailable for ${unitId}.`,
      );
    }
    writeCampaignUnitConstruction(db, {
      campaignId,
      unitId,
      unitRef,
      unitSource,
      sourceVersion,
      data,
    });
  }
}
