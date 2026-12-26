/**
 * A campaign's people on the pilot records: a recruit gets a record with the
 * skills of the offer, what a pilot earned in the campaign joins the one
 * total they spend from (`pilots.xp`), and an implant the campaign bought or
 * an ability it gave a new veteran becomes one of their abilities, once.
 *
 * Experience is added by the campaign's lifetime count, which only grows. The
 * row in `pilot_campaign_xp` holds how much of it was added, so a repeated or
 * late request, a day advanced twice, and a campaign restored to an earlier
 * day all add nothing. The first request adds what the campaign shows as
 * unspent, so a save from before this rule loses nothing and gains nothing.
 */
import type Database from 'better-sqlite3';

import type { ICampaignXpPayment } from '@/lib/campaign/authority/campaignCutoverMarker';
import type {
  CampaignPilotRecords,
  PilotWriteCampaign,
} from '@/lib/campaign/personnel/campaignPilotRecords';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';
import { checkCampaign } from '@/lib/campaign/authority/campaignHealth';
import { getSPADefinition } from '@/lib/spa';
import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { appendPilotPayment } from '@/services/pilots/campaignPilotXp';
import { pilotReversals } from '@/services/pilots/pilotExperienceJournal';
import { PilotStatus, PilotType } from '@/types/pilot';
import { generateUUID } from '@/utils/uuid';

/**
 * Apply `records` in one transaction. Pilots without a record who are not
 * recruits are skipped, and so are pilots of a Solo workspace, whose
 * experience only that workspace spends. Returns the ids of the pilots whose
 * record changed, and of those sent with abilities: the browser then gets
 * their abilities even when the first answer was lost.
 */
export function applyCampaignPilotRecords(
  db: Database.Database,
  { campaignId, pilots }: CampaignPilotRecords,
): readonly string[] {
  const changed = new Set<string>();
  const now = new Date().toISOString();
  const lifetime = db
    .prepare('SELECT total_xp_earned FROM pilots WHERE id = ?')
    .pluck();
  const enroll = db.prepare(`
    INSERT INTO pilots (
      id, name, type, status, gunnery, piloting, rank, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'MechWarrior', ?, ?)`);
  const readCredited = db
    .prepare(
      'SELECT credited FROM pilot_campaign_xp WHERE pilot_id = ? AND campaign_id = ?',
    )
    .pluck();
  const saveCredited = db.prepare(`
    INSERT INTO pilot_campaign_xp (pilot_id, campaign_id, credited)
    VALUES (?, ?, ?)
    ON CONFLICT (pilot_id, campaign_id) DO UPDATE SET credited = excluded.credited`);
  const addXp = db.prepare(`
    UPDATE pilots SET xp = xp + ?, total_xp_earned = total_xp_earned + ?,
      updated_at = ? WHERE id = ?`);

  // The table holds an ability once per pilot. A pilot who has bought the
  // opposite since keeps that one.
  const addAbility = db.prepare(`
    INSERT OR IGNORE INTO pilot_abilities (id, pilot_id, ability_id, acquired_date)
    SELECT @id, @pilotId, @ability, @now WHERE NOT EXISTS (
      SELECT 1 FROM pilot_abilities
       WHERE pilot_id = @pilotId AND ability_id = @opposite)`);

  db.transaction(() => {
    const payments: { pilotId: string; payment: ICampaignXpPayment }[] = [];
    for (const { pilotId, earned, unspent, recruit, ...given } of pilots) {
      if (pilotHeldBySoloWorkspace(db, pilotId)) continue;
      const before = lifetime.get(pilotId) as number | undefined;
      if (before === undefined) {
        if (!recruit) continue;
        const { name, gunnery, piloting } = recruit;
        enroll.run(
          pilotId,
          name,
          PilotType.Persistent,
          PilotStatus.Active,
          gunnery,
          piloting,
          now,
          now,
        );
        changed.add(pilotId);
      }
      const { implants = [], veteranAbility } = given;
      for (const ability of [...implants, veteranAbility]) {
        if (!ability) continue;
        addAbility.run({
          id: generateUUID(),
          pilotId,
          ability,
          now,
          opposite: getSPADefinition(ability)?.replaces ?? null,
        });
        changed.add(pilotId);
      }
      const credited = readCredited.get(pilotId, campaignId) as
        | number
        | undefined;
      if (credited !== undefined && earned <= credited) continue;
      const gained = credited === undefined ? unspent : earned - credited;
      if (gained > 0) {
        payments.push({
          pilotId,
          payment: { from: earned - gained, to: earned, lifetime: before ?? 0 },
        });
        addXp.run(gained, gained, now, pilotId);
        changed.add(pilotId);
      }
      saveCredited.run(pilotId, campaignId, earned);
    }
    if (payments.length) {
      const read = readCampaignMigrationMarker(campaignId, db);
      if (read.kind === 'ok') {
        const pilotXpPayments = { ...read.marker.pilotXpPayments };
        for (const { pilotId, payment } of payments) {
          const reversal = pilotReversals(db, pilotId).at(-1)?.revision;
          pilotXpPayments[pilotId] = appendPilotPayment(
            pilotXpPayments[pilotId],
            reversal ? { ...payment, reversal } : payment,
          );
        }
        writeCampaignMigrationMarker({ ...read.marker, pilotXpPayments }, db);
      }
    }
  }).immediate();
  return [...changed];
}

/** The answer to a page from before the campaign's last battle correction. */
export interface IOutdatedPage {
  readonly success: false;
  readonly error: string;
  /** The campaign's version to read. */
  readonly version: number;
}

/**
 * Runs a page's write to a pilot for a campaign, unless the page is from
 * before the campaign's last battle correction: it still holds what that one
 * took back, so nothing is written.
 */
export function writeForCampaign<T>(
  db: Database.Database,
  {
    campaignId,
    corrections,
  }: Pick<PilotWriteCampaign, 'campaignId'> & { readonly corrections?: number },
  write: () => T,
): T | IOutdatedPage {
  return db
    .transaction(() => {
      const row = db
        .prepare(
          `SELECT version,
                  CASE WHEN json_valid(payload) THEN json_array_length(payload, '$.body.battleCorrections') END AS corrections
             FROM campaigns WHERE id = ?`,
        )
        .get(campaignId) as
        | { readonly version: number; readonly corrections: number | null }
        | undefined;
      // A browser-only campaign has neither a row nor a journal marker.
      // A deleted campaign still has its journal. Its old pages have no write rights.
      if (
        row
          ? !checkCampaign(campaignId, db).damage &&
            (corrections === undefined || corrections >= (row.corrections ?? 0))
          : readCampaignMigrationMarker(campaignId, db).kind === 'not_found'
      )
        return write();
      return {
        success: false as const,
        error: 'This campaign has changed since. Load it again.',
        version: row?.version ?? 0,
      };
    })
    .immediate();
}

/**
 * `applyCampaignPilotRecords` for what a page sends, refused to a page from
 * before the campaign's last battle correction.
 *
 * A page that cannot say what it has seen runs an older version of the app. It
 * is served, but in a corrected campaign gets no more experience than the
 * saved roster shows; what it earned since is added once it sends it again.
 */
export function takeCampaignPilotRecords(
  db: Database.Database,
  sent: CampaignPilotRecords,
): readonly string[] | IOutdatedPage {
  const { campaignId, corrections } = sent;
  return writeForCampaign(db, sent, () => {
    if (corrections !== undefined) return applyCampaignPilotRecords(db, sent);
    const roster = db
      .prepare(
        `SELECT json_extract(payload, '$.body.rosterProjection.pilots')
             FROM campaigns WHERE id = ? AND json_valid(payload)
              AND json_array_length(payload, '$.body.battleCorrections') > 0`,
      )
      .pluck()
      .get(campaignId) as string | null | undefined;
    if (roster === undefined) return applyCampaignPilotRecords(db, sent);
    const saved = new Map(
      (JSON.parse(roster ?? '[]') as SavedPilots).map((pilot) => [
        pilot.pilotId,
        pilot,
      ]),
    );
    return applyCampaignPilotRecords(db, {
      ...sent,
      pilots: sent.pilots.map((pilot) => {
        const { campaignXpEarned = 0, xp = 0 } = saved.get(pilot.pilotId) ?? {};
        return {
          ...pilot,
          earned: Math.min(pilot.earned, campaignXpEarned),
          unspent: Math.min(pilot.unspent, xp),
        };
      }),
    });
  });
}

type SavedPilots = NonNullable<
  SerializedCampaign['body']['rosterProjection']
>['pilots'];
