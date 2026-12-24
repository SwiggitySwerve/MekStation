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

import type { CampaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';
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
  const exists = db.prepare('SELECT 1 FROM pilots WHERE id = ?');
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

  // The table holds an ability once per pilot.
  const addAbility = db.prepare(`
    INSERT OR IGNORE INTO pilot_abilities (id, pilot_id, ability_id, acquired_date)
    VALUES (?, ?, ?, ?)`);

  db.transaction(() => {
    for (const { pilotId, earned, unspent, recruit, ...given } of pilots) {
      if (pilotHeldBySoloWorkspace(db, pilotId)) continue;
      if (!exists.get(pilotId)) {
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
        addAbility.run(generateUUID(), pilotId, ability, now);
        changed.add(pilotId);
      }
      const credited = readCredited.get(pilotId, campaignId) as
        | number
        | undefined;
      if (credited !== undefined && earned <= credited) continue;
      const gained = credited === undefined ? unspent : earned - credited;
      if (gained > 0) {
        addXp.run(gained, gained, now, pilotId);
        changed.add(pilotId);
      }
      saveCredited.run(pilotId, campaignId, earned);
    }
  }).immediate();
  return [...changed];
}
