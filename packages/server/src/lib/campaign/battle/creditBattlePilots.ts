/** Writes one battle's career records and awards to the pilot vault. */
import type { IBattleOutcomePlan } from '@/lib/campaign/processors/planBattleOutcome';
import type { getPilotRepository } from '@/services/pilots/PilotRepository';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { IPilot } from '@/types/pilot';

import { planAutoAwards } from '@/lib/campaign/awards/planAutoAwards';

/** The planner sees the same vault pilots during a trial and a settlement. */
export function readBattlePilots(
  repository: Pick<ReturnType<typeof getPilotRepository>, 'getById'>,
  body: SerializedCampaignBody,
): readonly IPilot[] {
  return (body.rosterProjection?.pilots ?? []).flatMap(
    ({ pilotId }) => repository.getById(pilotId) ?? [],
  );
}

/**
 * Adds each pilot's record of the battle, and the awards it earned, evaluated
 * with those records in place. A pilot who already holds the battle keeps one
 * record; an award already held is not granted again. Returns the new awards.
 */
export function creditBattlePilots(
  repository: Pick<ReturnType<typeof getPilotRepository>, 'update'>,
  pilots: readonly IPilot[],
  plan: IBattleOutcomePlan,
  roster: readonly ICampaignRosterEntry[],
): { readonly awardId: string; readonly personName: string }[] {
  const credited = pilots.map((pilot) => {
    const record = plan.battleRecords.get(pilot.id);
    const held = pilot.battleRecords ?? [];
    return !record || held.some(({ matchId }) => matchId === record.matchId)
      ? pilot
      : { ...pilot, battleRecords: [...held, record] };
  });
  const grant = plan.effects.awards;
  const awards =
    grant &&
    planAutoAwards({
      campaign: plan.campaign,
      trigger: grant.trigger,
      participantPilotIds: grant.pilotIds,
      matchId: plan.summary.matchId,
      roster,
      pilots: credited,
    });
  const granted: { awardId: string; personName: string }[] = [];
  for (const pilot of credited) {
    if (!plan.battleRecords.has(pilot.id)) continue;
    const updated = awards?.get(pilot.id);
    const update = repository.update(pilot.id, {
      battleRecords: pilot.battleRecords,
      ...(updated && { awards: [...updated] }),
    });
    if (!update.success)
      throw new Error(update.error ?? 'Failed to credit pilot');
    const held = new Set(pilot.awards?.map((award) => award.awardId));
    for (const { awardId } of updated ?? [])
      if (!held.has(awardId)) granted.push({ awardId, personName: pilot.name });
  }
  return granted;
}
