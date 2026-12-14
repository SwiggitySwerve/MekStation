/**
 * Legacy routes and enrolled solo workspaces.
 *
 * Legacy endpoints refuse an enrolled app workspace with one message.
 *
 * A force assignment's campaign link (`campaign_id` + `roster_unit_id`)
 * names a campaign roster unit. For an enrolled app workspace only the
 * internal deployment path (`materializeSoloDeployment`) may write one, so
 * the public force routes refuse to attach, move, copy, edit or clear it.
 * A headless Phase 3 solo campaign has no workspace and is not protected
 * here: `findSoloWorkspace` is the one predicate.
 *
 * A pilot named by an enrolled workspace roster, deployed or in reserve,
 * is written only by that workspace's settlement, so the public pilot
 * routes refuse to edit, train or delete it.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import { pilotsNamedByCampaigns } from '@/services/campaignPersistence/CampaignRosterPilotReads';
import {
  findSoloWorkspace,
  soloWorkspaceIds,
} from '@/services/campaignPersistence/SoloWorkspaceStore';

export const SOLO_WORKSPACE_REFUSAL = 'Open this campaign in solo operations.';

function namesWorkspace(db: Database.Database, ids: readonly unknown[]) {
  return ids.some(
    (id) => typeof id === 'string' && id !== '' && !!findSoloWorkspace(db, id),
  );
}

function hasAssignments(db: Database.Database): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='force_assignments'",
      )
      .get(),
  );
}

/** True when a requested campaign link names an enrolled workspace. */
export function linksSoloWorkspace(
  db: Database.Database,
  campaignId: unknown,
): boolean {
  return namesWorkspace(db, [campaignId]);
}

/** True when any of these assignments already holds a protected link. */
export function assignmentsHoldSoloLink(
  db: Database.Database,
  assignmentIds: readonly string[],
): boolean {
  if (!hasAssignments(db)) return false;
  const read = db
    .prepare('SELECT campaign_id FROM force_assignments WHERE id = ?')
    .pluck();
  return namesWorkspace(
    db,
    assignmentIds.map((id) => read.get(id)),
  );
}

/** True when any assignment in this force holds a protected link. */
export function forceHoldsSoloLink(
  db: Database.Database,
  forceId: string,
): boolean {
  if (!hasAssignments(db)) return false;
  return namesWorkspace(
    db,
    db
      .prepare(
        'SELECT DISTINCT campaign_id FROM force_assignments WHERE force_id = ?',
      )
      .pluck()
      .all(forceId),
  );
}

/** True when an enrolled workspace roster names this pilot. */
export function pilotHeldBySoloWorkspace(
  db: Database.Database,
  pilotId: string,
): boolean {
  const enrolled = [...soloWorkspaceIds(db)];
  return pilotsNamedByCampaigns(db, [pilotId], enrolled).has(pilotId);
}
