/**
 * A mission choice goes stale when the units behind it do
 * (umbrella task 9.2, the readiness half).
 *
 * A participation record is a player saying "this force, this mission,
 * deploying or not". The campaign then keeps moving underneath it —
 * days advance, battles resolve, mechs are destroyed or damaged so they
 * must stay home.
 *
 * The `stale-revision` refusal in participation admission does not catch
 * this: nothing in production calls
 * `ICampaignHostRegistryEntry.advanceRevision`, so `entry.revision` never
 * moves. A stale choice that got through would fail the launch, where
 * `materializeCampaignMissionEncounter` throws on a blocked unit.
 *
 * COMPUTED, NOT STORED. This filters at read time from current state
 * rather than clearing records when something happens. A stored
 * "cleared" flag has to be maintained by every path that can invalidate
 * a unit, and the one path that forgets leaves a record that claims to
 * be fresh. A projection cannot drift from the state it is projected
 * from.
 *
 * AND ONLY THE AFFECTED ONE. The task's wording is exact: clear only the
 * readiness a change actually touched. One player losing a mech must not
 * reset the other player's choice.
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

/**
 * Whether a unit can still be taken on a mission.
 *
 * A unit MISSING from the roster is unusable too, not just one marked
 * destroyed — it was removed from the campaign, which is at least as
 * final.
 */
export function unitIsDeployable(
  unitId: string,
  rosterUnits: Readonly<Record<string, ICampaignRosterUnit>>,
): boolean {
  const unit = rosterUnits[unitId];
  if (unit === undefined) return false;
  return unit.status !== 'destroyed';
}

/**
 * Whether this participation still stands against the current roster.
 *
 * A `command-hq` choice survives anything: that player is not putting
 * units on the map, so the state of their force cannot invalidate it.
 * Only a `deploy` choice depends on its units still existing and on none
 * of them staying home for its damage.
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
