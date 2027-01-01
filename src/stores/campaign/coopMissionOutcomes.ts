/**
 * How a hosted co-op battle reaches the campaign host's page. The server puts
 * a finished battle on the saved campaign itself, so the page only opens the
 * new record. When the server could not (a campaign without a shared log), the
 * page applies the outcome and saves it. A match already on the campaign is
 * never recorded again, and one the game master withdrew is never recorded.
 */
import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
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
  | 'nothing-to-record'
  /** The game master withdrew the result: it counts for nothing. */
  | 'withdrawn';

interface IMissionReply {
  /** Whether the match is over, with or without a result. */
  readonly over: boolean;
  readonly outcome?: IAppliedCombatOutcome;
  readonly onCampaign: boolean;
  readonly withdrawn: boolean;
  /** The mission the match was launched for. */
  readonly mission?: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly missionId: string;
  };
}

/** The live campaign, while this browser hosts it. */
function hostedCampaign(campaignId: string): ICampaign | null {
  const { campaign } = getCampaignStore().getState();
  return campaign?.id === campaignId && campaign.coopSession?.mode === 'host'
    ? campaign
    : null;
}

async function readMission(
  sessionId: string,
  matchId: string,
  fetchImpl: typeof fetch,
): Promise<IMissionReply | null> {
  const token = readCoopCampaignToken(sessionId);
  if (!token) throw new Error('Your co-op sign-in is missing or has expired.');
  const response = await fetchImpl(
    `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
    {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token.wireToken}` },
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
    withdrawn = false,
  } = (await response.json()) as {
    readonly meta?: {
      readonly status?: string;
      readonly coopMission?: IMissionReply['mission'];
    };
    readonly outcome?: IAppliedCombatOutcome;
    readonly onCampaign?: boolean;
    readonly withdrawn?: boolean;
  };
  if (outcome) assertCombatOutcomeCurrent(outcome);
  return {
    over: meta?.status === 'completed',
    outcome,
    onCampaign,
    withdrawn,
    mission: meta?.coopMission,
  };
}

/** Brings a battle's result onto the campaign hosted in `sessionId`. */
async function putOnCampaign(
  campaignId: string,
  sessionId: string,
  { outcome, onCampaign, withdrawn }: IMissionReply,
): Promise<CoopMissionRecordResult> {
  if (!outcome) return 'not-finished';
  const store = getCampaignStore();
  // The player may have opened another campaign while the server answered.
  const campaign = hostedCampaign(campaignId);
  if (!campaign || getCoopMatchId(campaign.coopSession) !== sessionId)
    return 'nothing-to-record';
  const applied = isOutcomeApplied(store.getState(), campaign, outcome.matchId);
  if (onCampaign) {
    if (applied) return 'nothing-to-record';
    // Without that read the battle is not on this page's campaign.
    if (isOpeningAnother(campaignId)) throw new Error(CAMPAIGN_LEFT);
    if (
      !(await useCampaignPersistenceStore.getState().loadCampaign(campaignId))
    )
      throw new Error('The updated campaign could not be opened.');
    return 'recorded';
  }
  if (withdrawn) return 'withdrawn';
  // One applied here before, whose save failed, is only saved again.
  if (!applied) {
    store.getState().enqueueOutcome(withRosterUnits(outcome));
    await settleQueuedBattles();
    if (!hostedCampaign(campaignId)) throw new Error(CAMPAIGN_LEFT);
  }
  // The next launch reads the campaign the server holds, not this browser's.
  const saved = await store.getState().saveCampaign();
  if (!saved.committed)
    throw new Error(saved.reason ?? 'The campaign could not be saved.');
  return 'recorded';
}

/**
 * Brings exactly this battle's result onto the live campaign. The match id of a
 * mission's current battle follows how many the contract counts, so an older
 * battle is found only by its own id.
 */
export async function recordCoopBattle(
  campaignId: string,
  { missionId, matchId }: Pick<CoopBattle, 'missionId' | 'matchId'>,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<CoopMissionRecordResult> {
  const sessionId = getCoopMatchId(hostedCampaign(campaignId)?.coopSession);
  if (!sessionId) return 'nothing-to-record';
  const reply = await readMission(sessionId, matchId, fetchImpl);
  if (!reply?.outcome) return 'not-finished';
  const { mission, outcome } = reply;
  if (
    outcome.matchId !== matchId ||
    mission?.campaignId !== campaignId ||
    mission.sessionId !== sessionId ||
    mission.missionId !== missionId
  )
    throw new Error(
      'The server returned the result of another battle. Load the page again.',
    );
  return putOnCampaign(campaignId, sessionId, reply);
}

/** Brings a mission's current battle, once finished, onto the live campaign. */
export async function recordCoopMissionOutcome(
  campaignId: string,
  missionId: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<CoopMissionRecordResult> {
  const campaign = hostedCampaign(campaignId);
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
    async (matchId) =>
      isOutcomeApplied(getCampaignStore().getState(), campaign, matchId)
        ? applied
        : readMission(sessionId, matchId, fetchImpl),
    (reply) => reply !== applied && reply.over && !reply.outcome,
  );
  if (match === applied) return 'nothing-to-record';
  return match ? putOnCampaign(campaignId, sessionId, match) : 'not-finished';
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
