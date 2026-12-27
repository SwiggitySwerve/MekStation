/**
 * One cutover marker per campaign (`campaign_authority_migration`). A campaign
 * without a row has not been moved yet; a row that is not JSON reads as corrupt.
 */

import type Database from 'better-sqlite3';

import type {
  ICampaignCutoverMarker,
  ICampaignRepairOrigin,
} from '@/lib/campaign/authority/campaignCutoverMarker';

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
): Generator<ICampaignRepairOrigin & { readonly name: string | null }, void> {
  const next = db.prepare(`
    SELECT m.rowid AS position, m.campaign_id AS campaignId, c.name, m.payload
      FROM campaign_authority_migration m
      LEFT JOIN campaigns c ON c.id = m.campaign_id
     WHERE m.rowid > @position
       AND json_extract(CASE WHEN json_valid(m.payload) THEN m.payload END, '$.repairOf.campaignId') = @campaignId
     ORDER BY m.rowid DESC LIMIT 1
  `);
  let position = 0;
  for (;;) {
    const row = next.get({ campaignId, position }) as
      | {
          position: number;
          campaignId: string;
          name: string | null;
          payload: string;
        }
      | undefined;
    if (!row) return;
    const origin = (JSON.parse(row.payload) as ICampaignCutoverMarker)
      .repairOf!;
    yield {
      campaignId: row.campaignId,
      name: row.name,
      waiting: origin.waiting,
      version: origin.version,
    };
    campaignId = row.campaignId;
    position = row.position;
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
