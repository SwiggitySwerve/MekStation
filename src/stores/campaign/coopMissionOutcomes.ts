/**
 * How a hosted co-op battle reaches the campaign host's page. The server puts
 * a finished battle on the saved campaign itself, so the page only opens the
 * new record. When the server could not (a campaign without a shared log), the
 * page applies the outcome and saves it. One mission is one match id, and a
 * match already on the campaign is never recorded again.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { withRosterUnits } from '@/lib/campaign/coop/coopBattleResult';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { currentCoopMissionMatch } from '@/lib/campaign/coop/coopMissionMatchId';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { contractBattleIds } from '@/types/campaign/Mission';
import { assertCombatOutcomeCurrent } from '@/types/combat/CombatOutcome';

import { isOutcomeApplied } from './campaignBattleOutcomeState';
import { CAMPAIGN_LEFT, isOpeningAnother } from './campaignVisit';
import { settleQueuedBattles } from './settleQueuedBattles';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export type CoopMissionRecordResult =
  | 'recorded'
  | 'not-finished'
  /** This browser does not host the campaign, or the battle is on it already. */
  | 'nothing-to-record';

interface IMissionReply {
  /** Whether the match is over, with or without a result. */
  readonly over: boolean;
  readonly outcome?: IAppliedCombatOutcome;
  readonly onCampaign: boolean;
}

async function readMission(
  matchId: string,
  wireToken: string,
  fetchImpl: typeof fetch,
): Promise<IMissionReply | null> {
  const response = await fetchImpl(
    `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
    {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${wireToken}` },
    },
  );
  // The mission was planned but never launched as a hosted battle.
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(
      `The server did not return the battle's result (${response.status}).`,
    );
  const {
    meta,
    outcome,
    onCampaign = false,
  } = (await response.json()) as {
    readonly meta?: { readonly status?: string };
    readonly outcome?: IAppliedCombatOutcome;
    readonly onCampaign?: boolean;
  };
  if (outcome) assertCombatOutcomeCurrent(outcome);
  return { over: meta?.status === 'completed', outcome, onCampaign };
}

/** Brings one finished hosted mission onto the live campaign. */
export async function recordCoopMissionOutcome(
  campaignId: string,
  missionId: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<CoopMissionRecordResult> {
  const store = getCampaignStore();
  const hosted = (): ICampaign | null => {
    const { campaign } = store.getState();
    return campaign?.id === campaignId && campaign.coopSession?.mode === 'host'
      ? campaign
      : null;
  };
  const campaign = hosted();
  const sessionId = getCoopMatchId(campaign?.coopSession);
  if (!campaign || !sessionId) return 'nothing-to-record';
  const applied = Symbol('applied');
  const { match } = await currentCoopMissionMatch<
    IMissionReply | typeof applied
  >(
    {
      campaignId,
      sessionId,
      missionId,
      battlesFought: contractBattleIds(campaign.missions.get(missionId)).length,
      lostBattles: lostBattleIds(campaign),
    },
    async (matchId) => {
      if (isOutcomeApplied(store.getState(), campaign, matchId)) return applied;
      const token = readCoopCampaignToken(sessionId);
      if (!token)
        throw new Error('Your co-op sign-in is missing or has expired.');
      return readMission(matchId, token.wireToken, fetchImpl);
    },
    (reply) => reply !== applied && reply.over && !reply.outcome,
  );
  if (match === applied) return 'nothing-to-record';
  if (!match?.outcome) return 'not-finished';
  const { outcome, onCampaign } = match;
  // The player may have opened another campaign while the server answered.
  if (!hosted()) return 'nothing-to-record';
  if (onCampaign) {
    // Without that read the battle is not on this page's campaign.
    if (isOpeningAnother(campaignId)) throw new Error(CAMPAIGN_LEFT);
    if (
      !(await useCampaignPersistenceStore.getState().loadCampaign(campaignId))
    )
      throw new Error('The updated campaign could not be opened.');
    return 'recorded';
  }
  store.getState().enqueueOutcome(withRosterUnits(outcome));
  await settleQueuedBattles();
  if (!hosted()) throw new Error(CAMPAIGN_LEFT);
  // The next launch reads the campaign the server holds, not this browser's.
  const saved = await store.getState().saveCampaign();
  if (!saved.committed)
    throw new Error(saved.reason ?? 'The campaign could not be saved.');
  return 'recorded';
}

/**
 * Before `launching` starts, records every other finished hosted mission the
 * live campaign does not hold yet: a host who commanded from headquarters, or
 * left before the end, never saw the battle finish.
 */
export async function recordFinishedCoopMissions(
  launching: string,
): Promise<void> {
  const { campaign } = getCampaignStore().getState();
  if (campaign?.coopSession?.mode !== 'host') return;
  for (const [missionId, mission] of Array.from(campaign.missions)) {
    if (missionId === launching || mission.scenarioIds.length === 0) continue;
    if (isTerminalMissionStatus(mission.status)) continue;
    await recordCoopMissionOutcome(campaign.id, missionId);
  }
}
