/**
 * A choice is judged against the roster as it is now. The `stale-revision`
 * refusal cannot catch one that went stale (nothing in production calls
 * `advanceRevision`), and the launch would throw on a blocked unit. Only the
 * affected choice goes stale, and only a deploying force can.
 *
 * Computed at read time, never stored: a stored "cleared" flag would have to be
 * maintained by every path that can invalidate a unit.
 */

import type { ICampaignParticipationRecord } from '@/lib/campaign/coop/campaignForceRecords';
import type { ICampaignRosterUnit } from '@/types/campaign/CampaignSync';

import { whyCampaignUnitStaysHome } from '@/lib/campaign/coop/missionForces';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

/**
 * Reads the saved campaign once and answers whether damage keeps one of its
 * units home. With no database or no readable record, no unit does.
 */
export function savedCampaignStaysHome(
  campaignId: string,
): (unitId: string) => boolean {
  const saved = getSQLiteService().isInitialized()
    ? readCampaign(campaignId)
    : undefined;
  const body = saved?.kind === 'ok' ? saved.record.body : undefined;
  return (unitId) => whyCampaignUnitStaysHome(body, unitId) !== undefined;
}

/** Whether a unit can still be taken: one missing from the roster was removed. */
export function unitIsDeployable(
  unitId: string,
  rosterUnits: Readonly<Record<string, ICampaignRosterUnit>>,
): boolean {
  const unit = rosterUnits[unitId];
  if (unit === undefined) return false;
  return unit.status !== 'destroyed';
}

/**
 * Whether this participation still stands against the current roster. Only a
 * `deploy` choice depends on its units existing and not staying home.
 */
export function participationIsFresh(
  record: ICampaignParticipationRecord,
  rosterUnits: Readonly<Record<string, ICampaignRosterUnit>>,
  unitStaysHome?: (unitId: string) => boolean,
): boolean {
  if (record.choice !== 'deploy') return true;
  return (record.force?.unitIds ?? []).every(
    (unitId) =>
      unitIsDeployable(unitId, rosterUnits) && !unitStaysHome?.(unitId),
  );
}
