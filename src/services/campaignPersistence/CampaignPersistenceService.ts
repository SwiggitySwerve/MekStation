/**
 * Campaign Persistence Service
 *
 * Server-side store for `SerializedCampaign` envelopes. Per
 * `add-campaign-persistence` design D8 this persists through the shared
 * `mekstation.db` SQLite backend under a dedicated `campaigns` table
 * (its own keyspace) — no new database engine.
 *
 * Optimistic-concurrency stale-write guard (design D5): a `PUT` carries
 * the `baseVersion` the client last read. `saveCampaign` compares it to
 * the stored record's `version`; a mismatch returns a `conflict` result
 * carrying the current record rather than silently overwriting. A clean
 * write stores `version = baseVersion + 1`.
 *
 * D2 command gate: mutations run only when the stored (or incoming
 * create) authority is `source`. Replica rows are refused with the same
 * `kind: 'refused'` vocabulary as the replica store. Unknown roles fail
 * closed. `campaignRecordRow.plan` is the write chokepoint every PUT uses.
 *
 * @spec openspec/specs/campaign-persistence/spec.md
 * @see openspec/changes/archive/2026-05-19-add-campaign-persistence/design.md (D5, D8)
 * @see openspec/changes/archive/2026-12-09-design-campaign-authority-and-sync/design.md (D2)
 */

import type Database from 'better-sqlite3';

import type {
  ICampaignListOmission,
  ICampaignListResult,
} from '@/lib/campaign/persistence';
import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  evaluateSourceMutationGate,
  REPLICA_NOT_SOURCE_REFUSAL_REASON,
  sourceCampaignAuthority,
  UNKNOWN_AUTHORITY_ROLE_REASON,
} from '@/lib/campaign/authority/campaignAuthority';
import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { toCampaignSummary } from '@/lib/campaign/persistence';
import {
  storedReplayFenceOf,
  withoutClientFence,
} from '@/services/campaignPersistence/campaignSourceMaterialization';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { developmentBattleEnabled } from '@/types/gameplay/ReplayFidelityVersion';
import { logger } from '@/utils/logger';

import { deleteCampaignUnitConstructions } from './CampaignUnitConstructionStore';
import {
  captureAssignedConstructions,
  validateAssignmentClaims,
} from './captureAssignedConstructions';
import { activeSoloBattles } from './SoloBattleStore';
import { hasSoloBinding } from './SoloCampaignStore';
import { findSoloWorkspace, soloWorkspaceIds } from './SoloWorkspaceStore';

export type CampaignSaveResult =
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | { readonly kind: 'conflict'; readonly current: SerializedCampaign }
  | {
      readonly kind: 'refused';
      readonly reason: typeof REPLICA_NOT_SOURCE_REFUSAL_REASON;
    }
  | {
      readonly kind: 'failed';
      readonly reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON;
    };

export type CampaignReadResult =
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'corrupt'; readonly id: string }
  | {
      readonly kind: 'invalid_authority';
      readonly id: string;
      readonly reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON;
    };

export type CampaignDeleteResult =
  | { readonly kind: 'ok' }
  | {
      readonly kind: 'blocked';
      readonly reason: 'active-solo-battle' | 'solo-owner-required';
    }
  | {
      readonly kind: 'refused';
      readonly reason: typeof REPLICA_NOT_SOURCE_REFUSAL_REASON;
    }
  | {
      readonly kind: 'failed';
      readonly reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON;
    };

interface ICampaignRow {
  readonly payload: string;
}

/**
 * Read a stored campaign envelope by id. Migrates pre-D2 rows and
 * fails closed on an unknown authority role so GET never presents a
 * corrupt role as source.
 */
export function readCampaign(id: string): CampaignReadResult {
  const db = getSQLiteService().getDatabase();
  const row = db
    .prepare('SELECT payload FROM campaigns WHERE id = ?')
    .get(id) as ICampaignRow | undefined;
  if (!row) {
    return { kind: 'not_found' };
  }
  return parseStoredCampaignRow(id, row.payload);
}

/**
 * Persist a campaign envelope with optimistic concurrency and the D2
 * source-only write gate. Replica stored records are refused without
 * writing. Unknown roles fail closed. instanceId is the host singleton
 * on create and the stored value on update — never reminted per write.
 * Runs `campaignRecordRow.plan`, then `.write` for an `ok` plan, in one
 * transaction on the service handle.
 */
export function saveCampaign(
  envelope: SerializedCampaign,
  baseVersion: number,
): CampaignSaveResult {
  return persistSourceRecord(envelope, baseVersion, 'save');
}

/** A browser copy predates this database. Import can only create a row. */
export function adoptLegacyCampaignRecord(
  envelope: SerializedCampaign,
): CampaignSaveResult {
  return persistSourceRecord(envelope, 0, 'legacy-adoption');
}

function persistSourceRecord(
  envelope: SerializedCampaign,
  baseVersion: number,
  origin: 'save' | 'legacy-adoption',
): CampaignSaveResult {
  const db = getSQLiteService().getDatabase();
  const hostInstanceId = getOrCreateHostInstanceId(db);

  const tx = db.transaction((): CampaignSaveResult => {
    const plan = campaignRecordRow.plan(
      db,
      envelope,
      baseVersion,
      hostInstanceId,
    );
    if (plan.kind === 'ok') campaignRecordRow.write(db, plan.record, origin);
    return plan;
  });

  return tx();
}

/**
 * The `campaigns` row write on a BORROWED handle, split so the journal
 * writer's transaction can run it (it may not nest `saveCampaign`): `plan`
 * reads the row only and decides the save; `write` stores a planned record
 * with no check of its own, so it is correct only in the plan's transaction.
 */
export const campaignRecordRow = {
  /** `ok` with the record the row becomes, or `saveCampaign`'s refusal. */
  plan(
    db: Database.Database,
    envelope: SerializedCampaign,
    baseVersion: number,
    hostInstanceId: string,
    verifiedOwnerId?: string,
  ): CampaignSaveResult {
    const row = db
      .prepare('SELECT version, payload FROM campaigns WHERE id = ?')
      .get(envelope.campaignId) as
      | { version: number; payload: string }
      | undefined;
    const currentVersion = row ? row.version : 0;
    const workspace = row && findSoloWorkspace(db, envelope.campaignId);
    if (workspace && workspace.ownerId !== verifiedOwnerId)
      return conflictFromStoredRow(row, envelope, hostInstanceId);

    const prepared = prepareCampaignWrite({
      db,
      envelope,
      hostInstanceId,
      row,
    });
    if (prepared.kind !== 'ok') {
      return prepared;
    }

    // The `sourceReplayFence` guard, beside the `baseVersion` CAS and ahead
    // of it, because it catches what the CAS cannot: a whole-envelope PUT
    // whose base version is CURRENT but whose body was minted without ever
    // seeing the source materialization that produced that version. The CAS
    // would wave that through and the materialization would be gone.
    //
    // A client never sets this field — the stored fence is the only one that
    // counts — so carrying the stored value back is exactly what a PUT that
    // has seen the materialization does, and is impossible for one that has
    // not. Recovery is the same 409 the stale-write guard already produces,
    // carrying the current record, whose fence says what the client was
    // standing behind. Bridging that into a refresh the client can act on
    // without a reload is task 6.4's; this guard is what makes the gap
    // refuse loudly instead of losing the mission silently.
    const storedFence =
      row === undefined ? null : storedReplayFenceOf(row.payload);
    if (
      storedFence !== null &&
      envelope.sourceReplayFence?.rootPublicRevision !==
        storedFence.rootPublicRevision
    ) {
      return conflictFromStoredRow(row, prepared.record, hostInstanceId);
    }

    if (baseVersion !== currentVersion) {
      return conflictFromStoredRow(row, prepared.record, hostInstanceId);
    }

    validateAssignmentClaims(prepared.record);
    const nextVersion = baseVersion + 1;
    const stored: SerializedCampaign = {
      ...withoutClientFence(prepared.record),
      version: nextVersion,
      // Conditional, never an enumerable `undefined`: an unfenced row stays
      // byte-identical to what it was before this field existed.
      ...(storedFence === null ? {} : { sourceReplayFence: storedFence }),
    };
    return { kind: 'ok', record: stored };
  },

  /** Update in place. REPLACE fires deletion triggers and revokes ownership. */
  write(
    db: Database.Database,
    stored: SerializedCampaign,
    origin: 'save' | 'legacy-adoption' = 'save',
  ): void {
    if (origin === 'save') captureAssignedConstructions(db, stored);
    db.prepare(
      `INSERT INTO campaigns
         (id, version, schema_version, name, faction_id, campaign_date,
          balance, saved_at, origin_device_id, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         version=excluded.version, schema_version=excluded.schema_version,
         name=excluded.name, faction_id=excluded.faction_id,
         campaign_date=excluded.campaign_date, balance=excluded.balance,
         saved_at=excluded.saved_at, origin_device_id=excluded.origin_device_id,
         payload=excluded.payload`,
    ).run(
      stored.campaignId,
      stored.version,
      stored.schemaVersion,
      stored.body.name,
      stored.body.factionId,
      stored.body.currentDate,
      stored.body.finances.balance,
      stored.savedAt,
      stored.originDeviceId,
      JSON.stringify(stored),
    );
  },
};

export type StoreReplicaResult =
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | {
      readonly kind: 'refused';
      readonly reason: 'not-a-replica' | 'would-overwrite-source';
    };

/**
 * Persists a redeemed REPLICA record.
 *
 * `saveCampaign` refuses to write a replica envelope, and that is
 * correct: it is the command path, and D2 says commands execute only at
 * the source. Redeeming a share is not a command - it is the act of
 * INSTANTIATING the replica in the first place - so it needs its own
 * narrow door rather than a loosened gate.
 *
 * The door is deliberately hard to misuse. It refuses anything that is
 * not a replica envelope, so it cannot be used to sneak a source write
 * past the command gate; and it refuses to overwrite a record this host
 * SOURCES, so a share can never demote local authority. The redeem flow
 * checks that too - this is the same invariant enforced again at the
 * layer that actually owns the row, because a check that only lives in
 * the caller is one refactor away from being gone.
 */
export function storeRedeemedReplica(
  record: SerializedCampaign,
): StoreReplicaResult {
  if (record.authority.role !== 'replica') {
    return { kind: 'refused', reason: 'not-a-replica' };
  }
  const db = getSQLiteService().getDatabase();
  const tx = db.transaction((): StoreReplicaResult => {
    const row = db
      .prepare('SELECT version, payload FROM campaigns WHERE id = ?')
      .get(record.campaignId) as
      | { version: number; payload: string }
      | undefined;
    if (row) {
      let storedJson: unknown = null;
      try {
        storedJson = JSON.parse(row.payload);
      } catch {
        // An unreadable local row is not a source we can confirm, but it
        // is also not something to silently clobber.
        return { kind: 'refused', reason: 'would-overwrite-source' };
      }
      const existing = hydrateCampaignRecord(storedJson, record.instanceId);
      if (
        existing.kind === 'failed' ||
        existing.record.authority.role === 'source'
      ) {
        return { kind: 'refused', reason: 'would-overwrite-source' };
      }
    }
    const nextVersion = (row?.version ?? 0) + 1;
    const stored: SerializedCampaign = { ...record, version: nextVersion };
    db.prepare(
      `INSERT OR REPLACE INTO campaigns
         (id, version, schema_version, name, faction_id, campaign_date,
          balance, saved_at, origin_device_id, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      stored.campaignId,
      stored.version,
      stored.schemaVersion,
      stored.body.name,
      stored.body.factionId,
      stored.body.currentDate,
      stored.body.finances.balance,
      stored.savedAt,
      stored.originDeviceId,
      JSON.stringify(stored),
    );
    return { kind: 'ok', record: stored };
  });
  return tx();
}

/**
 * Remove a stored campaign record. Idempotent for missing rows. Replica
 * and unknown-authority rows are not deleted — those are mutations.
 */
export function deleteCampaign(id: string): CampaignDeleteResult {
  const db = getSQLiteService().getDatabase();
  const remove = db.transaction((): CampaignDeleteResult => {
    if (findSoloWorkspace(db, id))
      return { kind: 'blocked', reason: 'solo-owner-required' };
    if (activeSoloBattles(db, id).length)
      return { kind: 'blocked', reason: 'active-solo-battle' };
    deleteCampaignUnitConstructions(db, id);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
    return { kind: 'ok' };
  });
  const row = db
    .prepare('SELECT payload FROM campaigns WHERE id = ?')
    .get(id) as ICampaignRow | undefined;
  if (!row) {
    return { kind: 'ok' };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(row.payload);
  } catch {
    return remove.immediate();
  }
  const hostInstanceId = getOrCreateHostInstanceId(db);
  const hydrated = hydrateCampaignRecord(parsedJson, hostInstanceId);
  if (hydrated.kind === 'failed') {
    return hydrated;
  }
  const gate = evaluateSourceMutationGate(hydrated.record.authority);
  if (gate.kind !== 'ok') {
    return gate;
  }
  return remove.immediate();
}

/**
 * List every stored campaign as a lightweight `ICampaignSummary`.
 * Corrupt JSON and unknown-authority rows are skipped so one bad
 * payload cannot kill the list or appear as a source. Skipped ids
 * are returned in `omitted` (id and reason only) so the API can
 * surface the gap without leaking the unreadable payload.
 */
export function listCampaignSummaries(): ICampaignListResult {
  const db = getSQLiteService().getDatabase();
  const hostInstanceId = getOrCreateHostInstanceId(db);
  const rows = db
    .prepare('SELECT id, payload FROM campaigns ORDER BY saved_at DESC')
    .all() as Array<{ id: string; payload: string }>;

  const summaries: ICampaignSummary[] = [];
  const workspaces = rows.length ? soloWorkspaceIds(db) : new Set<string>();
  const showWorkspaces = developmentBattleEnabled();
  const omitted: ICampaignListOmission[] = [];
  for (const row of rows) {
    // Keep development saves intact when this build cannot open them.
    if (!showWorkspaces && workspaces.has(row.id)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.payload);
    } catch {
      logger.warn(
        '[CampaignPersistence] skipping corrupt campaign row in list',
        { id: row.id },
      );
      omitted.push({ id: row.id, reason: 'corrupt' });
      continue;
    }
    const hydrated = hydrateCampaignRecord(parsed, hostInstanceId);
    if (hydrated.kind === 'failed') {
      logger.warn(
        '[CampaignPersistence] skipping unknown-authority campaign row in list',
        { id: row.id },
      );
      omitted.push({ id: row.id, reason: 'invalid_authority' });
      continue;
    }
    const summary = toCampaignSummary(hydrated.record);
    const { body } = hydrated.record;
    summaries.push(
      workspaces.has(row.id)
        ? {
            ...summary,
            solo: {
              personnel: body.rosterProjection?.pilots.length ?? 0,
              forces: body.forces.length,
              missions: body.rosterProjection?.missionCount ?? 0,
            },
          }
        : summary,
    );
  }
  return { summaries, omitted };
}

/**
 * Parse one stored payload: JSON, migrate, authority. Used by GET.
 */
function parseStoredCampaignRow(
  id: string,
  payload: string,
): CampaignReadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { kind: 'corrupt', id };
  }
  const hostInstanceId = getOrCreateHostInstanceId();
  const hydrated = hydrateCampaignRecord(parsed, hostInstanceId);
  if (hydrated.kind === 'failed') {
    return {
      kind: 'invalid_authority',
      id,
      reason: hydrated.reason,
    };
  }
  return { kind: 'ok', record: hydrated.record };
}

type PreparedWrite =
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | {
      readonly kind: 'refused';
      readonly reason: typeof REPLICA_NOT_SOURCE_REFUSAL_REASON;
    }
  | {
      readonly kind: 'failed';
      readonly reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON;
    };

/**
 * Hydrate incoming and stored envelopes, refuse replica mutation, and
 * pin instanceId/authority. Extracted so saveCampaign stays the CAS
 * writer rather than mixing identity rules with SQL.
 */
function prepareCampaignWrite(args: {
  readonly db: Database.Database;
  readonly envelope: SerializedCampaign;
  readonly hostInstanceId: string;
  readonly row: { version: number; payload: string } | undefined;
}): PreparedWrite {
  // Campaign choices are changed only by SetHouseRules. This is shared by
  // legacy adoption, initial PUT, snapshot writes and journal checkpoints.
  const { houseRules: _untrusted, ...body } = args.envelope.body;
  const incoming = hydrateCampaignRecord(
    { ...args.envelope, body },
    args.hostInstanceId,
  );
  if (incoming.kind === 'failed') {
    return incoming;
  }
  const incomingGate = evaluateSourceMutationGate(incoming.record.authority);
  if (incomingGate.kind !== 'ok') {
    return incomingGate;
  }

  if (!args.row) {
    return {
      kind: 'ok',
      record: {
        ...incoming.record,
        instanceId: args.hostInstanceId,
        authority: sourceCampaignAuthority(),
      },
    };
  }

  let storedJson: unknown;
  try {
    storedJson = JSON.parse(args.row.payload);
  } catch {
    // An ordinary PUT can repair a legacy row, but it cannot reconstruct
    // the server-owned selection or authority of an unreadable solo row.
    if (hasSoloBinding(args.db, args.envelope.campaignId))
      return { kind: 'failed', reason: UNKNOWN_AUTHORITY_ROLE_REASON };
    return {
      kind: 'ok',
      record: {
        ...incoming.record,
        instanceId: args.hostInstanceId,
        authority: sourceCampaignAuthority(),
      },
    };
  }

  const stored = hydrateCampaignRecord(storedJson, args.hostInstanceId);
  if (stored.kind === 'failed') {
    return stored;
  }
  const storedGate = evaluateSourceMutationGate(stored.record.authority);
  if (storedGate.kind !== 'ok') {
    return storedGate;
  }
  return {
    kind: 'ok',
    record: {
      ...incoming.record,
      body:
        stored.record.body.houseRules === undefined
          ? incoming.record.body
          : {
              ...incoming.record.body,
              houseRules: stored.record.body.houseRules,
            },
      instanceId: stored.record.instanceId,
      authority: stored.record.authority,
    },
  };
}

/**
 * Build a conflict result from the stored row. The current record is
 * the stored envelope, not the incoming write.
 */
function conflictFromStoredRow(
  row: { version: number; payload: string } | undefined,
  fallback: SerializedCampaign,
  hostInstanceId: string,
): CampaignSaveResult {
  if (!row) {
    return { kind: 'conflict', current: fallback };
  }
  let storedJson: unknown;
  try {
    storedJson = JSON.parse(row.payload);
  } catch {
    return { kind: 'conflict', current: { ...fallback, version: row.version } };
  }
  const stored = hydrateCampaignRecord(storedJson, hostInstanceId);
  if (stored.kind === 'failed') {
    return stored;
  }
  return { kind: 'conflict', current: stored.record };
}
