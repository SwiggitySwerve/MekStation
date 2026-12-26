/**
 * Durable store for campaign authority cutover markers.
 *
 * One row per campaign in the `campaign_authority_migration` table
 * (migration 9), payload = the JSON `ICampaignCutoverMarker`. Follows the
 * `CampaignPersistenceService` idiom: tagged-union reads so corrupt JSON
 * surfaces as an explicit variant instead of a throw crossing the API
 * boundary, and the shared `mekstation.db` backend — no new engine.
 *
 * A campaign with no row is in implicit `legacy` state (the pre-migration
 * world); writers persist the first marker when migration begins.
 */

import type Database from 'better-sqlite3';

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

export type CampaignMigrationMarkerReadResult =
  | { readonly kind: 'ok'; readonly marker: ICampaignCutoverMarker }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'corrupt'; readonly campaignId: string };

interface IMarkerRow {
  readonly payload: string;
}

/**
 * Read the campaign's marker on `db` (default: the service handle; a
 * journal writer's transaction passes its own): `not_found` for no row,
 * `corrupt` for a payload that is not JSON.
 */
export function readCampaignMigrationMarker(
  campaignId: string,
  db: Database.Database = getSQLiteService().getDatabase(),
): CampaignMigrationMarkerReadResult {
  const row = db
    .prepare(
      'SELECT payload FROM campaign_authority_migration WHERE campaign_id = ?',
    )
    .get(campaignId) as IMarkerRow | undefined;
  if (!row) {
    return { kind: 'not_found' };
  }
  try {
    return {
      kind: 'ok',
      marker: JSON.parse(row.payload) as ICampaignCutoverMarker,
    };
  } catch {
    return { kind: 'corrupt', campaignId };
  }
}

/** Upsert the marker on `db` (default: the service handle); legality lives in the caller. */
export function writeCampaignMigrationMarker(
  marker: ICampaignCutoverMarker,
  db: Database.Database = getSQLiteService().getDatabase(),
): void {
  db.prepare(
    `INSERT INTO campaign_authority_migration (campaign_id, payload)
     VALUES (@campaignId, @payload)
     ON CONFLICT(campaign_id) DO UPDATE SET payload = @payload`,
  ).run({ campaignId: marker.campaignId, payload: JSON.stringify(marker) });
}

/**
 * Follow the newest branch through deleted copies. A deleted campaign's
 * marker and XP receipt both survive. Only the first edge refers to the
 * original save version. Later versions belong to their own campaigns.
 */
export function* campaignRepairLine(
  db: Database.Database,
  campaignId: string,
  version?: number,
) {
  const next = db.prepare(`
    SELECT m.rowid AS position, m.campaign_id AS campaignId, c.name, m.payload
      FROM campaign_authority_migration m
      LEFT JOIN campaigns c ON c.id = m.campaign_id
     WHERE m.rowid > @position
       AND json_extract(CASE WHEN json_valid(m.payload) THEN m.payload END, '$.repairOf.campaignId') = @campaignId
       AND (@version IS NULL OR json_extract(CASE WHEN json_valid(m.payload) THEN m.payload END, '$.repairOf.version') = @version)
     ORDER BY m.rowid DESC LIMIT 1
  `);
  let position = 0;
  for (;;) {
    const row = next.get({ campaignId, position, version: version ?? null }) as
      | {
          position: number;
          campaignId: string;
          name: string | null;
          payload: string;
        }
      | undefined;
    if (!row) return;
    yield {
      campaignId: row.campaignId,
      name: row.name,
      waiting: (JSON.parse(row.payload) as ICampaignCutoverMarker).repairOf
        ?.waiting,
    };
    campaignId = row.campaignId;
    position = row.position;
    version = undefined;
  }
}

/** A surviving descendant is still the playable repair of its ancestors. */
export function latestCampaignRepair(
  db: Database.Database,
  campaignId: string,
): { readonly campaignId: string; readonly name: string } | undefined {
  let latest;
  for (const copy of campaignRepairLine(db, campaignId)) {
    if (copy.name !== null)
      latest = { campaignId: copy.campaignId, name: copy.name };
  }
  return latest;
}
