/**
 * A save by the live co-op host that moves the campaign's date is its day
 * advance. It passes the same checks as an AdvanceDay command sent over the
 * socket (bindCampaignSyncConnection, CampaignMatchHostIntent).
 */

import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { sourceRowMarketIntentContext } from '@/lib/campaign/authority/campaignSourceMarketContext';
import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import {
  formatCampaignProgressionRefusalReason,
  PROGRESSION_BLOCKED_BEHIND,
} from '@/lib/multiplayer/server/CampaignProgressionGate';
import { loadStarMap } from '@/lib/starmap/starMap';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

const daysMoved = (
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
): number =>
  campaignDaysBetween(
    new Date(stored.currentDate),
    new Date(incoming.currentDate),
  );

/**
 * Why `live` may not move from `stored` to `incoming` now; undefined when it
 * may, and for a save that moves no date.
 */
export async function liveDayAdvanceRefusal(
  live: ICampaignHostRegistryEntry,
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
): Promise<
  | {
      readonly code: 'CAMPAIGN_NOT_CONVERGED' | 'SYSTEM_CLOSED';
      readonly reason: string;
    }
  | undefined
> {
  if (!(daysMoved(stored, incoming) > 0)) return undefined;
  const { currentSystemId } = incoming;
  if (currentSystemId && currentSystemId !== stored.currentSystemId) {
    await loadStarMap();
    const { journeyClosed } = sourceRowMarketIntentContext(
      live.campaignId,
      () => getSQLiteService().getDatabase(),
    );
    if (journeyClosed?.(currentSystemId))
      return { code: 'SYSTEM_CLOSED', reason: 'system-closed' };
  }
  const { evaluateProgression, evaluateScenarioLaunch } = live.syncSession;
  const gate = await evaluateProgression(
    evaluateScenarioLaunch,
    (verdict) =>
      !verdict.ok && verdict.reason === PROGRESSION_BLOCKED_BEHIND
        ? verdict.behind.map((row) => row.participantId)
        : null,
    false,
  );
  return gate.ok
    ? undefined
    : {
        code: 'CAMPAIGN_NOT_CONVERGED',
        reason: formatCampaignProgressionRefusalReason(gate),
      };
}

/**
 * Tell the guests of a campaign saved before every campaign had a shared log
 * the date its host's save moved to. Such a save appends no snapshot, so the
 * date is all they get.
 */
export async function announceDayWithoutLog(
  live: ICampaignHostRegistryEntry,
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
): Promise<void> {
  const days = daysMoved(stored, incoming);
  if (!(days > 0)) return;
  await live.host.applyHostIntent({
    kind: 'AdvanceDay',
    campaignId: live.campaignId,
    intentId: `host-advance-day-${live.campaignId}-${stored.currentDate}`,
    payload: { days },
  });
}
