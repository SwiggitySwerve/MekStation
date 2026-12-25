import type Database from 'better-sqlite3';

/** Only a receipt in the campaign inbox establishes delivery. */
export function campaignHasTakenDelivery(
  db: Database.Database,
  outcomeId: string,
): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM campaign_combat_outcome_inbox
          WHERE outcome_id = ? LIMIT 1`,
      )
      .get(outcomeId) !== undefined
  );
}
