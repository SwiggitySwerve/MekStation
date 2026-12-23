/**
 * How a hosted co-op battle reaches the campaign that launched it. The server
 * fights the battle and keeps its events; only the campaign host's browser
 * holds and saves the campaign, so it asks the server for a finished
 * mission's outcome and records it. One mission is one match id, and a match
 * already on the campaign is never recorded again.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { contractBattleIds } from '@/types/campaign/Mission';
import { assertCombatOutcomeCurrent } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { isOutcomeApplied } from './campaignBattleOutcomeState';
import { settleQueuedBattles } from './settleQueuedBattles';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export type CoopMissionRecordResult =
  | 'recorded'
  | 'not-finished'
  /** This browser does not host the campaign, or the battle is on it already. */
  | 'nothing-to-record';

/** A hosted battle names its units by their roster ids. */
function withRosterUnits(
  outcome: IAppliedCombatOutcome,
): IAppliedCombatOutcome {
  return {
    ...outcome,
    unitManifest: Object.fromEntries(
      outcome.unitDeltas
        .filter((delta) => delta.side === GameSide.Player)
        .map(({ unitId }) => [unitId, { rosterUnitId: unitId }]),
    ),
  };
}

async function readFinishedOutcome(
  matchId: string,
  wireToken: string,
  fetchImpl: typeof fetch,
): Promise<IAppliedCombatOutcome | null> {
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
  const { outcome } = (await response.json()) as {
    readonly outcome?: IAppliedCombatOutcome;
  };
  if (!outcome) return null;
  assertCombatOutcomeCurrent(outcome);
  return outcome;
}

/** Records one finished hosted mission on the live campaign and saves it. */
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
  const matchId = coopMissionMatchId(
    campaignId,
    sessionId,
    missionId,
    contractBattleIds(campaign.missions.get(missionId)).length,
  );
  if (isOutcomeApplied(store.getState(), campaign, matchId))
    return 'nothing-to-record';
  const token = readCoopCampaignToken(sessionId);
  if (!token) throw new Error('Your co-op sign-in is missing or has expired.');
  const outcome = await readFinishedOutcome(
    matchId,
    token.wireToken,
    fetchImpl,
  );
  if (!outcome) return 'not-finished';
  // The player may have opened another campaign while the server answered.
  if (!hosted()) return 'nothing-to-record';
  store.getState().enqueueOutcome(withRosterUnits(outcome));
  await settleQueuedBattles();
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
