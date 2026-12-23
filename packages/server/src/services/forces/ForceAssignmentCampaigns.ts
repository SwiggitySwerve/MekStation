/**
 * Assignment ownership is independent of force summaries and client routes.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

export function hasForceAssignments(db: Database.Database): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='force_assignments'",
      )
      .get(),
  );
}

/** Collect both sides without resolving or discarding missing unit references. */
export function assignedCampaignIds(
  db: Database.Database,
  ...forceIds: readonly (string | undefined)[]
): string[] {
  if (!hasForceAssignments(db)) return [];
  const read = db
    .prepare(
      'SELECT DISTINCT campaign_id FROM force_assignments WHERE force_id=? AND campaign_id IS NOT NULL',
    )
    .pluck();
  return [
    ...new Set(
      forceIds.flatMap((id) =>
        id === undefined ? [] : (read.all(id) as string[]),
      ),
    ),
  ];
}
