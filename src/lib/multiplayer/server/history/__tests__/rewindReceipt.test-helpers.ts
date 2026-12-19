/** @spec openspec/changes/harden-gm-two-player-campaign-sessions/specs/gm-combat-interventions/spec.md */
import type Database from 'better-sqlite3';

export function recordCampaignReceipt(
  db: Database.Database,
  outcomeId: string,
  receivedAt: string,
): void {
  db.prepare(
    `INSERT INTO campaign_combat_outcome_inbox
       (outcome_id, outcome_version, campaign_id, command_id, command_digest,
        first_stream_revision, last_stream_revision, first_commit_position,
        last_commit_position, received_at)
     VALUES (?, 1, 'campaign-1', 'cmd-1', ?, 1, 1, 1, 1, ?)`,
  ).run(outcomeId, 'a'.repeat(64), receivedAt);
}
