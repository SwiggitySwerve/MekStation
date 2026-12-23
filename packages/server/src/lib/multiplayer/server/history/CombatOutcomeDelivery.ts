/** @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/gm-combat-interventions/spec.md */
import type Database from 'better-sqlite3';

/**
 * Highest inbox receipt for this outcome, or null when no campaign has
 * taken delivery. WHAT: version plus the persisted command_digest.
 * WHY: presence is the 13.4 fact, the number is the next-command
 * discriminator, and commandDigest is the binding expectedDigest must
 * name so a caller cannot advertise a digest it did not observe.
 */
export function readDeliveredOutcomeReceipt(
  db: Database.Database,
  outcomeId: string,
): {
  readonly outcomeVersion: number;
  readonly commandDigest: string;
} | null {
  const row = db
    .prepare(
      `SELECT outcome_version AS outcomeVersion,
              command_digest AS commandDigest
         FROM campaign_combat_outcome_inbox
        WHERE outcome_id = ?
        ORDER BY outcome_version DESC
        LIMIT 1`,
    )
    .get(outcomeId) as
    | { readonly outcomeVersion: number; readonly commandDigest: string }
    | undefined;
  return row === undefined ? null : row;
}

/** Only a receipt in the campaign inbox establishes delivery. */
export function campaignHasTakenDelivery(
  db: Database.Database,
  outcomeId: string,
): boolean {
  return readDeliveredOutcomeReceipt(db, outcomeId) !== null;
}
