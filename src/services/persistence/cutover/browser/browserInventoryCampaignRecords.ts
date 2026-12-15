/**
 * Campaign-bearing localStorage values: campaign bodies (the active copy in
 * `campaign-store` and each `campaign-<id>` record), their pending and
 * processed outcomes, the pending-write marker and the campaign roster.
 * Readers take the value the lifecycle owner resolved (`IEffective`), so a
 * nested item points at the exact entry its bytes came from.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import { parsePendingWrite } from '@/lib/campaign/persistence/campaignPendingWrite';
import { CAMPAIGN_ROSTER_STORE_VERSION } from '@/stores/campaign/useCampaignRosterStore';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { hashState } from '@/utils/events/hashUtils';

import { designLink } from './browserInventoryIndexedDb';
import {
  addIssue,
  asRecord,
  draftItem,
  nonEmptyString,
  type IItemDraft,
} from './browserInventoryItems';
import {
  BrowserInventoryIssueCode as Issue,
  BrowserInventoryJoinFamily as Family,
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  type IBrowserInventorySource,
} from './browserInventoryTypes';

/** Per campaign id, the body hash of each local copy seen. */
export type CampaignCopies = Map<
  string,
  { readonly item: IItemDraft; readonly hash: string }[]
>;

/** The value an item was read from: the key itself or its lifecycle slot. */
export interface IEffective {
  readonly source: Omit<IBrowserInventorySource, 'path'>;
  /** Path prefix inside the source value. */
  readonly prefix: string;
  readonly text: string;
}

export function nested(
  kind: Kind,
  effective: IEffective,
  path: string,
  parent: IItemDraft,
  fields: Parameters<typeof draftItem>[3] = {},
): IItemDraft {
  return draftItem(
    kind,
    { ...effective.source, path: `${effective.prefix}${path}` },
    parent.versions,
    { campaignId: parent.campaignId, ...fields },
  );
}

export function campaignLink(
  item: IItemDraft,
  campaignId: string | null,
): void {
  if (!campaignId) return;
  item.campaignId = campaignId;
  item.links.push({
    kind: LinkKind.Campaign,
    id: campaignId,
    state: 'external',
  });
}

/** Outcome items for one campaign body; flags a match both pending and processed. */
function readOutcomes(
  body: Record<string, unknown>,
  bodyPath: string,
  effective: IEffective,
  parent: IItemDraft,
): IItemDraft[] {
  const out: IItemDraft[] = [];
  const pending = body.pendingBattleOutcomes;
  const processed = body.processedBattleIds;
  if (!Array.isArray(pending)) {
    addIssue(parent, Issue.MissingField, 'pendingBattleOutcomes');
  }
  if (!Array.isArray(processed)) {
    addIssue(parent, Issue.MissingField, 'processedBattleIds');
  }
  const processedIds = new Set(Array.isArray(processed) ? processed : []);
  (Array.isArray(processed) ? processed : []).forEach((matchId, i) => {
    const item = nested(
      Kind.ProcessedOutcome,
      effective,
      `${bodyPath}.processedBattleIds[${i}]`,
      parent,
    );
    item.id = nonEmptyString(matchId);
    if (item.id === null) addIssue(item, Issue.MissingField, 'match id');
    else
      item.links.push({ kind: LinkKind.Match, id: item.id, state: 'external' });
    out.push(item);
  });
  (Array.isArray(pending) ? pending : []).forEach((outcome, i) => {
    const item = nested(
      Kind.PendingOutcome,
      effective,
      `${bodyPath}.pendingBattleOutcomes[${i}]`,
      parent,
    );
    item.id = nonEmptyString(asRecord(outcome)?.matchId);
    if (item.id === null) {
      addIssue(item, Issue.InvalidNestedEnvelope, 'matchId');
    } else {
      item.links.push({ kind: LinkKind.Match, id: item.id, state: 'external' });
      if (processedIds.has(item.id)) {
        addIssue(item, Issue.OutcomeBothPendingAndProcessed, 'matchId');
      }
    }
    out.push(item);
  });
  return out;
}

export function readCampaignBody(
  copiesById: CampaignCopies,
  body: Record<string, unknown>,
  bodyPath: string,
  effective: IEffective,
  item: IItemDraft,
): IItemDraft[] {
  const id = nonEmptyString(body.id);
  if (id === null) {
    addIssue(item, Issue.MissingField, 'campaign id');
    return [];
  }
  item.id = id;
  item.campaignId = id;
  item.joinKey = { family: Family.Campaign, id };
  const copies = copiesById.get(id) ?? [];
  copies.push({ item, hash: hashState(body) });
  copiesById.set(id, copies);
  return readOutcomes(body, bodyPath, effective, item);
}

export function readActiveCopy(
  copiesById: CampaignCopies,
  state: Record<string, unknown>,
  effective: IEffective,
  item: IItemDraft,
): IItemDraft[] {
  const campaign = state.campaign;
  if (campaign === null || campaign === undefined) return [];
  const body = asRecord(campaign);
  if (!body) {
    addIssue(item, Issue.InvalidNestedEnvelope, 'state.campaign');
    return [];
  }
  const out = readCampaignBody(
    copiesById,
    body,
    '.state.campaign',
    effective,
    item,
  );
  if (state.pendingWrite !== undefined && state.pendingWrite !== null) {
    const marker = nested(
      Kind.PendingWrite,
      effective,
      '.state.pendingWrite',
      item,
    );
    const parsed = parsePendingWrite(state.pendingWrite);
    if (!parsed) {
      addIssue(marker, Issue.InvalidNestedEnvelope, 'pendingWrite');
    } else {
      marker.id = parsed.campaignId;
      if (parsed.campaignId !== item.id) {
        addIssue(marker, Issue.IdKeyMismatch, 'pendingWrite.campaignId');
      }
    }
    out.push(marker);
  }
  return out;
}

export function readRoster(
  state: Record<string, unknown>,
  effective: IEffective,
  item: IItemDraft,
): IItemDraft[] {
  const version = item.versions.envelope;
  if (version === null || version < CAMPAIGN_ROSTER_STORE_VERSION) {
    addIssue(item, Issue.RequiresMigration, `version ${String(version)}`);
  } else if (version > CAMPAIGN_ROSTER_STORE_VERSION) {
    addIssue(item, Issue.UnsupportedVersion, `version ${version}`);
  }
  campaignLink(item, nonEmptyString(state.campaignId));
  const out: IItemDraft[] = [];
  const pilots = Array.isArray(state.pilots) ? state.pilots : [];
  const units = Array.isArray(state.units) ? state.units : [];
  if (!Array.isArray(state.pilots))
    addIssue(item, Issue.MissingField, 'pilots');
  if (!Array.isArray(state.units)) addIssue(item, Issue.MissingField, 'units');
  const pilotIds = new Set<string>();
  pilots.forEach((pilot, i) => {
    const entry = nested(
      Kind.RosterPilot,
      effective,
      `.state.pilots[${i}]`,
      item,
    );
    entry.id = nonEmptyString(asRecord(pilot)?.pilotId);
    if (entry.id === null) addIssue(entry, Issue.MissingField, 'pilotId');
    else {
      pilotIds.add(entry.id);
      entry.joinKey = { family: Family.Pilot, id: entry.id };
    }
    out.push(entry);
  });
  units.forEach((raw, i) => {
    const entry = nested(
      Kind.RosterUnit,
      effective,
      `.state.units[${i}]`,
      item,
    );
    const unit = asRecord(raw);
    entry.id = nonEmptyString(unit?.unitId);
    if (entry.id === null) addIssue(entry, Issue.MissingField, 'unitId');
    const source = parseRosterUnitSource(unit?.unitSource);
    const unitRef = nonEmptyString(unit?.unitRef);
    if (source.kind === 'invalid') {
      addIssue(entry, Issue.InvalidNestedEnvelope, 'unitSource');
    } else if (
      source.source === 'custom' &&
      unit?.sourceVersion !== undefined &&
      !isSavedDesignVersion(unit.sourceVersion)
    ) {
      addIssue(entry, Issue.InvalidNestedEnvelope, 'sourceVersion');
    } else if (unitRef) {
      entry.links.push(designLink(source.source, unitRef, unit?.sourceVersion));
    }
    const pilotId = nonEmptyString(unit?.pilotId);
    if (pilotId) {
      const known = pilotIds.has(pilotId);
      entry.links.push({
        kind: LinkKind.RosterPilot,
        id: pilotId,
        state: known ? 'resolved' : 'dangling',
      });
      if (!known) addIssue(entry, Issue.DanglingReference, 'pilotId');
    }
    out.push(entry);
  });
  return out;
}

/** Marks every copy of a campaign whose body differs from another copy. */
export function flagDivergentCopies(copiesById: CampaignCopies): void {
  for (const copies of copiesById.values()) {
    if (new Set(copies.map((c) => c.hash)).size > 1) {
      for (const { item } of copies) {
        addIssue(
          item,
          Issue.DivergentCampaignCopies,
          `${copies.length} copies`,
        );
      }
    }
  }
}
