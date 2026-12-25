/**
 * Campaign envelopes and the ids inside them: roster units with their
 * design, construction and pilot, combat states, forces, missions, battle
 * outcomes and the co-op session. The envelope is parsed but never
 * migrated, because migration needs a host identity and may rewrite it;
 * an older schema is reported as `needsMigration`.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { matchesAssignment } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { ENCOUNTER_OPENINGS_TABLE } from '@/services/encounter/EncounterOpeningReceipt';
import { HOSTED_ENCOUNTER_LINKS_TABLE } from '@/services/encounter/hostedEncounterLinkTable';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';
import { itemAt } from '@/utils/indexed';

import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';
import { customDesignId, type IDesignIndex } from './designLinks';
import {
  RULE_DECISIONS_TABLE,
  RULE_RECEIPTS_TABLE,
  RULE_REVIEWS_TABLE,
} from './ruleLinks';
import { indexBy, type SqliteLinkCollector } from './sqliteLinkCollector';
import {
  integer,
  type ISqliteLinkRow,
  type SqliteLinkReader,
  text,
  textSha256,
} from './sqliteLinkReader';
import {
  type ICampaignIdentity,
  type ICampaignRosterUnitIdentity,
  type ISqliteRecordRef,
  SqliteLinkFindingCode,
  SqliteLinkKind,
  SqliteLinkSeverity,
} from './sqliteLinkTypes';

export interface IParsedCampaign {
  readonly row: ISqliteLinkRow;
  readonly identity: ICampaignIdentity;
  readonly record: SerializedCampaign | null;
}

export interface ICampaignIndex {
  readonly rows: Map<string, ISqliteLinkRow[]>;
  readonly parsed: Map<string, IParsedCampaign>;
}

/** Tables whose rows belong to one campaign through this column. */
const CAMPAIGN_SCOPED: ReadonlyArray<readonly [string, string]> = [
  ['campaign_unit_construction', 'campaign_id'],
  ['campaign_unit_instances', 'campaign_id'],
  ['campaign_pilot_instances', 'campaign_id'],
  ['campaign_combat_outcome_inbox', 'campaign_id'],
  ['campaign_session', 'campaign_id'],
  ['campaign_session_participant', 'campaign_id'],
  ['campaign_session_force_claim', 'campaign_id'],
  ['solo_campaign_owners', 'campaign_id'],
  ['solo_campaign_workspaces', 'campaign_id'],
  ['solo_battles', 'campaign_id'],
  ['solo_battle_receipts', 'campaign_id'],
  ['solo_encounter_sources', 'campaign_id'],
  ['force_assignments', 'campaign_id'],
  // Phase 5 tables their owners create on first use.
  [ENCOUNTER_OPENINGS_TABLE, 'campaign_id'],
  [HOSTED_ENCOUNTER_LINKS_TABLE, 'campaign_id'],
  [RULE_DECISIONS_TABLE, 'campaignId'],
  [RULE_RECEIPTS_TABLE, 'campaign_id'],
  [RULE_REVIEWS_TABLE, 'campaign_id'],
];

const ids = (values: unknown): string[] =>
  Array.isArray(values)
    ? values.filter((value): value is string => typeof value === 'string')
    : [];

function parseEnvelope(payload: string | null): SerializedCampaign | null {
  if (payload === null) return null;
  try {
    const value: unknown = JSON.parse(payload);
    const body = (value as SerializedCampaign | null)?.body;
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (value as SerializedCampaign)
      : null;
  } catch {
    return null;
  }
}

function rosterIdentity(
  unit: Record<string, unknown>,
  states: Record<string, unknown>,
): ICampaignRosterUnitIdentity {
  const unitId = String(unit.unitId);
  const state = Object.hasOwn(states, unitId) ? states[unitId] : undefined;
  return {
    unitId,
    unitRef: typeof unit.unitRef === 'string' ? unit.unitRef : null,
    unitSource: typeof unit.unitSource === 'string' ? unit.unitSource : null,
    sourceVersion:
      typeof unit.sourceVersion === 'number' ? unit.sourceVersion : null,
    pilotId: typeof unit.pilotId === 'string' ? unit.pilotId : null,
    combatStateSha256:
      state === undefined ? null : sha256Hex(canonicalJson(state)),
  };
}

function identify(
  row: ISqliteLinkRow,
  out: SqliteLinkCollector,
): IParsedCampaign {
  const campaignId = text(row.cells.id) ?? '';
  const record = parseEnvelope(text(row.cells.payload));
  const body = record?.body;
  const roster = body?.rosterProjection;
  const states = (body?.unitCombatStates ?? {}) as Record<string, unknown>;
  const schemaVersion =
    typeof record?.schemaVersion === 'number' ? record.schemaVersion : null;
  const coop = body?.coopSession;
  const identity: ICampaignIdentity = {
    campaignId,
    ref: row.ref,
    writeVersion: integer(row.cells.version) ?? 0,
    schemaVersion,
    needsMigration:
      schemaVersion !== null && schemaVersion < CURRENT_CAMPAIGN_SCHEMA_VERSION,
    payloadSha256: textSha256(row.cells.payload),
    parsed: record !== null,
    roster: (Array.isArray(roster?.units) ? roster.units : []).map((unit) =>
      rosterIdentity(unit as Record<string, unknown>, states),
    ),
    rosterPilotIds: (Array.isArray(roster?.pilots) ? roster.pilots : []).map(
      (pilot) => String(pilot.pilotId),
    ),
    forceIds: (Array.isArray(body?.forces) ? body.forces : []).map(([id]) =>
      String(id),
    ),
    missionIds: (Array.isArray(body?.missions) ? body.missions : []).map(
      ([id]) => String(id),
    ),
    pendingOutcomeMatchIds: (Array.isArray(body?.pendingBattleOutcomes)
      ? body.pendingBattleOutcomes
      : []
    ).map((outcome) => String(outcome?.matchId)),
    processedBattleIds: ids(body?.processedBattleIds),
    coopSession: coop
      ? {
          mode: typeof coop.mode === 'string' ? coop.mode : null,
          matchId: coop.matchId ?? null,
          hostMatchId: coop.hostMatchId ?? null,
        }
      : null,
  };
  const mismatch = (detail: string) =>
    out.finding(
      SqliteLinkFindingCode.IdentityMismatch,
      SqliteLinkSeverity.Conflict,
      [row.ref],
      `campaign ${campaignId}: ${detail}`,
    );
  if (!record) {
    out.finding(
      SqliteLinkFindingCode.UnparseableRecord,
      SqliteLinkSeverity.Unsupported,
      [row.ref],
      `campaign ${campaignId}: the payload is not a campaign envelope`,
    );
    return { row, identity, record };
  }
  if (schemaVersion === null || schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION)
    out.finding(
      SqliteLinkFindingCode.UnsupportedSchemaVersion,
      SqliteLinkSeverity.Unsupported,
      [row.ref],
      `campaign ${campaignId}: schema ${String(record.schemaVersion)} is newer than ${CURRENT_CAMPAIGN_SCHEMA_VERSION} or missing`,
    );
  if (record.campaignId !== campaignId)
    mismatch('the envelope names another campaign id');
  if (body!.id !== campaignId) mismatch('the body names another campaign id');
  if (roster && roster.campaignId !== campaignId)
    mismatch('the roster names another campaign id');
  return { row, identity, record };
}

export function scanCampaigns(
  reader: SqliteLinkReader,
  out: SqliteLinkCollector,
): ICampaignIndex {
  const rows = indexBy(reader.table('campaigns').rows, (row) =>
    text(row.cells.id),
  );
  const parsed = new Map<string, IParsedCampaign>();
  for (const [id, group] of rows)
    parsed.set(id, identify(itemAt(group, 0), out));
  for (const [table, column] of CAMPAIGN_SCOPED) {
    for (const row of reader.table(table).rows) {
      const campaignId = text(row.cells[column]);
      if (campaignId === null) continue;
      out.link({
        kind: SqliteLinkKind.RowToCampaign,
        from: row.ref,
        field: column,
        targetId: campaignId,
        targets: (rows.get(campaignId) ?? []).map((target) => target.ref),
        required: true,
      });
    }
  }
  return { rows, parsed };
}

/**
 * Roster units whose frozen construction is required, by campaign: each
 * unit a solo battle's launch manifest names. Solo launch admits only a
 * verified bound copy (`lib/campaign/battle/soloDeployment.ts`), the copy
 * is write-once and removed only with its campaign, and settlement reads it
 * again. Without that evidence a missing copy may be a legacy or adopted
 * assignment, so it stays optional. An unreadable save names no unit; the
 * battle scan reports it.
 */
function deployedRosterUnits(
  reader: SqliteLinkReader,
): Map<string, Set<string>> {
  const deployed = new Map<string, Set<string>>();
  for (const row of reader.table('solo_battles').rows) {
    const campaignId = text(row.cells.campaign_id);
    let manifest: unknown;
    try {
      manifest = (
        JSON.parse(text(row.cells.save) ?? 'null') as {
          deployment?: { unitManifest?: unknown };
        } | null
      )?.deployment?.unitManifest;
    } catch {
      continue;
    }
    if (campaignId === null || !manifest || typeof manifest !== 'object')
      continue;
    for (const entry of Object.values(manifest)) {
      const unitId = (entry as { rosterUnitId?: unknown } | null)?.rosterUnitId;
      if (typeof unitId !== 'string') continue;
      deployed.set(
        campaignId,
        (deployed.get(campaignId) ?? new Set()).add(unitId),
      );
    }
  }
  return deployed;
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return [
    ...new Set(values.filter((value) => seen.has(value) || !seen.add(value))),
  ];
}

/** Links from inside each envelope to rows and to other envelope members. */
export function linkCampaignMembers(
  reader: SqliteLinkReader,
  campaigns: ICampaignIndex,
  designs: IDesignIndex,
  out: SqliteLinkCollector,
): void {
  const constructions = indexBy(
    reader.table('campaign_unit_construction').rows,
    (row) =>
      JSON.stringify([text(row.cells.campaign_id), text(row.cells.unit_id)]),
  );
  const vaultPilots = indexBy(reader.table('pilots').rows, (row) =>
    text(row.cells.id),
  );
  const deployed = deployedRosterUnits(reader);
  for (const { row, identity, record } of campaigns.parsed.values()) {
    if (!record) continue;
    const from = row.ref;
    const self: ISqliteRecordRef[] = [from];
    const id = identity.campaignId;
    const unitIds = identity.roster.map((unit) => unit.unitId);
    for (const [what, list] of [
      ['roster unit', unitIds],
      ['roster pilot', identity.rosterPilotIds],
      ['force', identity.forceIds],
      ['mission', identity.missionIds],
      ['pending outcome', identity.pendingOutcomeMatchIds],
    ] as const) {
      for (const dup of duplicates(list))
        out.finding(
          SqliteLinkFindingCode.DuplicateIdentity,
          SqliteLinkSeverity.Ambiguous,
          self,
          `campaign ${id}: ${what} ${dup} appears more than once`,
        );
    }
    const members = (list: readonly string[], target: string) =>
      list.filter((value) => value === target).map(() => from);
    for (const unit of identity.roster) {
      const field = `payload.body.rosterProjection.units[${unit.unitId}]`;
      const source = parseRosterUnitSource(unit.unitSource ?? undefined);
      if (source.kind === 'invalid')
        out.finding(
          SqliteLinkFindingCode.UnsupportedValue,
          SqliteLinkSeverity.Unsupported,
          self,
          `campaign ${id}: ${field}.unitSource is not canonical or custom`,
        );
      const copies = constructions.get(JSON.stringify([id, unit.unitId])) ?? [];
      if (unit.unitRef !== null) {
        out.link({
          kind: SqliteLinkKind.RosterUnitToConstruction,
          from,
          field: `${field}.unitId`,
          targetId: unit.unitId,
          targets: copies.map((copy) => copy.ref),
          required: deployed.get(id)?.has(unit.unitId) ?? false,
        });
        const designId = customDesignId(unit.unitRef);
        if (designId !== null)
          out.link({
            kind: SqliteLinkKind.RosterUnitToDesign,
            from,
            field: `${field}.unitRef`,
            targetId: designId,
            targets: (designs.designs.get(designId) ?? []).map(
              (design) => design.ref,
            ),
            required: false,
          });
      }
      const copy = copies[0];
      if (
        copy &&
        source.kind !== 'invalid' &&
        !matchesAssignment(
          {
            campaignId: id,
            unitId: unit.unitId,
            unitRef: text(copy.cells.unit_ref) ?? '',
            unitSource:
              text(copy.cells.unit_source) === 'custom'
                ? 'custom'
                : 'canonical',
            ...(integer(copy.cells.source_version) === null
              ? {}
              : { sourceVersion: integer(copy.cells.source_version)! }),
            data: '',
          },
          {
            unitId: unit.unitId,
            unitRef: unit.unitRef ?? '',
            unitSource: source.source,
            ...(unit.sourceVersion === null
              ? {}
              : { sourceVersion: unit.sourceVersion }),
          },
        )
      )
        out.finding(
          SqliteLinkFindingCode.IdentityMismatch,
          SqliteLinkSeverity.Conflict,
          [from, copy.ref],
          `campaign ${id}: roster unit ${unit.unitId} names another design than its frozen construction`,
        );
      if (unit.pilotId !== null)
        out.link({
          kind: SqliteLinkKind.RosterUnitToPilot,
          from,
          field: `${field}.pilotId`,
          targetId: unit.pilotId,
          targets: members(identity.rosterPilotIds, unit.pilotId),
          required: true,
        });
    }
    for (const pilotId of new Set(identity.rosterPilotIds))
      out.link({
        kind: SqliteLinkKind.RosterPilotToVaultPilot,
        from,
        field: 'payload.body.rosterProjection.pilots[].pilotId',
        targetId: pilotId,
        targets: (vaultPilots.get(pilotId) ?? []).map((pilot) => pilot.ref),
        required: false,
      });
    const states = (record.body.unitCombatStates ?? {}) as Record<
      string,
      { unitId?: unknown }
    >;
    for (const [key, state] of Object.entries(states)) {
      out.link({
        kind: SqliteLinkKind.CombatStateToRosterUnit,
        from,
        field: `payload.body.unitCombatStates[${key}]`,
        targetId: key,
        targets: members(unitIds, key),
        required: true,
      });
      if (state?.unitId !== key)
        out.finding(
          SqliteLinkFindingCode.IdentityMismatch,
          SqliteLinkSeverity.Conflict,
          self,
          `campaign ${id}: combat state ${key} is recorded for another unit id`,
        );
    }
    for (const [forceId, force] of record.body.forces ?? [])
      for (const unitId of ids(force?.unitIds))
        out.link({
          kind: SqliteLinkKind.ForceToRosterUnit,
          from,
          field: `payload.body.forces[${forceId}].unitIds`,
          targetId: unitId,
          targets: members(unitIds, unitId),
          required: true,
        });
    const processed = new Set(identity.processedBattleIds);
    for (const matchId of identity.pendingOutcomeMatchIds.filter((match) =>
      processed.has(match),
    ))
      out.finding(
        SqliteLinkFindingCode.OutcomePendingAndProcessed,
        SqliteLinkSeverity.Conflict,
        self,
        `campaign ${id}: battle ${matchId} is both pending and processed`,
      );
  }
}
