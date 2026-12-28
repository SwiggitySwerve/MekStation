/** Reading saved games and their summaries does not require the write or battle services. */
import type Database from 'better-sqlite3';

import type {
  ICampaignListOmission,
  ICampaignListResult,
} from '@/lib/campaign/persistence/campaignListOmissions';
import type {
  ICampaignSummary,
  SerializedCampaign,
} from '@/types/campaign/SerializedCampaign';

import { UNKNOWN_AUTHORITY_ROLE_REASON } from '@/lib/campaign/authority/campaignAuthority';
import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { toCampaignSummary } from '@/lib/campaign/persistence/campaignEnvelope';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { logger } from '@/utils/logger';

import { readCampaignRows, type IStoredCampaignRow } from './campaignRows';
import { soloWorkspaceIds } from './SoloWorkspaceStore';

export type CampaignReadResult =
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'corrupt'; readonly id: string }
  | {
      readonly kind: 'invalid_authority';
      readonly id: string;
      readonly reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON;
    };

interface ICampaignRow {
  readonly payload: string;
}

/** Read the stored text. Each operation decides how to handle a missing or corrupt row. */
export function readCampaignPayloadRow(
  db: Database.Database,
  id: string,
): ICampaignRow | undefined {
  return db.prepare('SELECT payload FROM campaigns WHERE id = ?').get(id) as
    | ICampaignRow
    | undefined;
}

/**
 * Read a stored campaign envelope by id. Migrates pre-D2 rows and
 * fails closed on an unknown authority role so GET never presents a
 * corrupt role as source.
 */
export function readCampaign(
  id: string,
  db: Database.Database = getSQLiteService().getDatabase(),
): CampaignReadResult {
  const row = readCampaignPayloadRow(db, id);
  if (!row) {
    return { kind: 'not_found' };
  }
  return parseStoredCampaignRow(id, row.payload, getOrCreateHostInstanceId(db));
}

/**
 * List every stored campaign as a lightweight `ICampaignSummary`.
 * Corrupt JSON and unknown-authority rows are skipped so one bad
 * payload cannot kill the list or appear as a source. Skipped ids
 * are returned in `omitted` (id, name and reason only) so the API can
 * surface the gap without leaking the unreadable payload.
 */
export function summarizeCampaignRows(
  rows: readonly IStoredCampaignRow[],
  db: Database.Database = getSQLiteService().getDatabase(),
): ICampaignListResult {
  if (rows.length === 0) {
    return { summaries: [], omitted: [] };
  }
  const hostInstanceId = getOrCreateHostInstanceId(db);
  const summaries: ICampaignSummary[] = [];
  const workspaces = soloWorkspaceIds(db);
  const omitted: ICampaignListOmission[] = [];
  for (const row of rows) {
    const hydrated = parseStoredCampaignRow(
      row.id,
      row.payload,
      hostInstanceId,
    );
    if (
      hydrated.kind !== 'ok' ||
      !canLoadCampaignRecord(hydrated.record, row.id)
    ) {
      logger.warn(
        '[CampaignPersistence] skipping unreadable campaign row in list',
        { id: row.id },
      );
      omitted.push({
        id: row.id,
        name: row.name,
        reason:
          hydrated.kind === 'invalid_authority'
            ? 'invalid_authority'
            : 'corrupt',
      });
      continue;
    }
    const summary = toCampaignSummary(hydrated.record);
    const { body } = hydrated.record;
    summaries.push(
      workspaces.has(row.id)
        ? {
            ...summary,
            solo: {
              personnel: body.rosterProjection?.pilots?.length ?? 0,
              forces: body.forces?.length ?? 0,
              missions: body.rosterProjection?.missionCount ?? 0,
            },
          }
        : summary,
    );
  }
  return { summaries, omitted };
}

export function listCampaignSummaries(): ICampaignListResult {
  const db = getSQLiteService().getDatabase();
  return summarizeCampaignRows(readCampaignRows(db), db);
}

/**
 * Parse one stored payload: JSON, migrate, authority. Used by GET.
 */
function parseStoredCampaignRow(
  id: string,
  payload: string,
  hostInstanceId: string,
): CampaignReadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { kind: 'corrupt', id };
  }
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
