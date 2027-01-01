import type { NextRouter } from 'next/router';

import type { ICoopForceContribution } from '@/lib/campaign/coop/composeCoopEncounter';
import type { IMadeMissionMap } from '@/lib/campaign/encounter/missionBoard';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';

import { unstartedContractRefusal } from '@/lib/campaign/contracts/contractArrival';
import { battleToFight } from '@/lib/campaign/contracts/contractBattles';
import {
  CoopMissionCheckpointConflict,
  CoopMissionLaunchRefusal,
  CoopReinforcementsRolled,
  runCoopMissionLaunch,
  hasCoopSession,
  type CoopCampaign,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { requestCoopSettlement } from '@/lib/campaign/coop/requestCoopSettlement';
import { CAMPAIGN_LEFT, whileStaying } from '@/stores/campaign/campaignVisit';
import {
  recordCoopMissionOutcome,
  recordFinishedCoopMissions,
} from '@/stores/campaign/coopMissionOutcomes';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { hasContractLifecycleRule } from '@/types/campaign/ContractLifecycleRules';
import {
  contractBattleIds,
  isContract,
  type IMission,
} from '@/types/campaign/Mission';

import type { MissionGround } from './missionLaunchPage.helpers';

import { coopMissionFailureText } from './coopMissionRefusalWords';
import { syncLaunchedMission } from './missionLaunchPage.checkpoint';
import {
  coopDestination,
  joinRecordedCoopMission,
  prepareCoopMission,
} from './missionLaunchPage.coop';
import {
  requirePilotRecords,
  surfacePageLaunchFailure,
} from './missionLaunchPage.guards';
import { withLaunchedEncounter } from './missionLaunchPage.helpers';
import { launchSinglePlayerMissionFromPage } from './missionLaunchPage.solo';

export { syncLaunchedMission };
export type CampaignPageStore = ReturnType<typeof useCampaignStore>;
export interface ILaunchMissionInput {
  readonly campaign: ICampaign | null;
  readonly campaignKey: string | null;
  readonly missionKey: string | null;
  /** The contract battle picked on the Missions page. */
  readonly battleKey?: string | null;
  readonly matchId: string | null;
  /** Co-op: the ground the host chose; absent, the weather's. */
  readonly ground?: MissionGround | null;
  /** The map of the battle's site as the page shows it, for the launch to take. */
  readonly map?: IMadeMissionMap;
  /** Co-op: what the battle hides, a value of the Hidden Information options. */
  readonly hidden?: string;
  /** Co-op: the host lets other forces arrive later in this battle. */
  readonly forcesArriveLater?: boolean;
  /** Every player who brings a force, when all players have picked. */
  readonly contributions?: readonly ICoopForceContribution[];
  readonly localChoice: CoopParticipationChoice;
  readonly readinessProjection: IMissionReadinessProjection;
  readonly router: Pick<NextRouter, 'push'>;
  readonly store: CampaignPageStore;
  readonly setLaunchError: (error: string | null) => void;
  readonly setIsLaunching: (isLaunching: boolean) => void;
  /** Co-op: the server fights the launched battle, and nobody plays it. */
  readonly settle?: boolean;
  /** Co-op: the battle is on the server and the host is on their way to it. */
  readonly onLaunched?: () => void;
  /** These forces rolled now; the launch waits until the player read it. */
  readonly onReinforcementsRolled?: (forces: readonly string[]) => void;
  /** Aborted when the player leaves the page; the launch then opens nothing. */
  readonly left: AbortSignal;
}

export interface ICoopLaunchMissionInput extends ILaunchMissionInput {
  readonly campaign: CoopCampaign;
  readonly missionKey: string;
  readonly matchId: string;
  readonly contributions: readonly ICoopForceContribution[];
}

export async function launchMissionFromPage(
  input: ILaunchMissionInput,
): Promise<void> {
  if (!input.campaignKey || !input.missionKey) {
    return;
  }

  if (hasCoopSession(input.campaign)) {
    if (input.campaign.coopSession.mode === 'guest') {
      await joinRecordedCoopMission(input);
      return;
    }
    if (!input.matchId || !input.contributions) {
      return;
    }
    await launchCoopMissionFromPage({
      ...input,
      campaign: input.campaign,
      matchId: input.matchId,
      missionKey: input.missionKey,
      contributions: input.contributions,
    });
    return;
  }

  if (!input.campaign) {
    return;
  }

  await launchSinglePlayerMissionFromPage({
    ...input,
    campaign: input.campaign,
    campaignKey: input.campaignKey,
    missionKey: input.missionKey,
  });
}

export function missionForCampaign(
  campaign: ICampaign | null,
  missionKey: string | null,
): ReturnType<ICampaign['missions']['get']> {
  return campaign && missionKey ? campaign.missions.get(missionKey) : undefined;
}

const isStagedContract = (mission: IMission | undefined): boolean =>
  !!mission &&
  isContract(mission) &&
  hasContractLifecycleRule(mission, 'stagedCompletion');

async function launchCoopMissionFromPage(
  input: ICoopLaunchMissionInput,
): Promise<void> {
  const {
    campaign,
    missionKey,
    matchId,
    store,
    setLaunchError,
    setIsLaunching,
    router,
  } = input;
  if (store.getState().dayAdvanceInFlight) {
    setLaunchError('The campaign clock is advancing. Try again in a moment.');
    return;
  }
  const { missions, currentDate } = campaign;
  const unstarted = unstartedContractRefusal(
    missions.get(missionKey),
    currentDate,
  );
  if (unstarted) {
    setLaunchError(unstarted);
    return;
  }
  // An answer for a visit that ended changes and opens nothing. The attempt
  // keeps the battle, and launching again goes on from there.
  const isHere = whileStaying(campaign.id);
  // Now, not after a wait: the refusal shown by then is another launch's.
  useCampaignPersistenceStore.getState().clearLaunchConflict();
  // A contract holds several battles. The last one must be on it before the
  // next launch, which would otherwise reopen the finished battle.
  if (isStagedContract(campaign.missions.get(missionKey))) {
    try {
      await recordCoopMissionOutcome(campaign.id, missionKey);
    } catch (error) {
      surfacePageLaunchFailure(error, setLaunchError, isHere);
      return;
    }
  }
  const live = store.getState().campaign;
  const latest: ICoopLaunchMissionInput =
    live?.id === campaign.id && hasCoopSession(live)
      ? { ...input, campaign: live }
      : input;
  const battle = battleToFight(
    latest.campaign.missions.get(missionKey),
    input.battleKey,
  );
  const outcome = await runCoopMissionLaunch({
    owner: store,
    key: [
      campaign.id,
      matchId,
      missionKey,
      ...contractBattleIds(latest.campaign.missions.get(missionKey)),
      ...lostBattleIds(latest.campaign),
      ...(battle ? [battle.id] : []),
    ],
    request: JSON.stringify([
      input.ground ?? null,
      input.hidden ?? '',
      !!input.forcesArriveLater,
      input.contributions.map(({ playerId, participation, force }) => [
        playerId,
        participation,
        force.id,
        force.unitIds,
      ]),
    ]),
    prepare: async () => {
      // The server starts each unit from its saved record.
      await recordFinishedCoopMissions(missionKey);
      await requirePilotRecords();
      const launch = await prepareCoopMission(latest, isHere);
      if (!isHere()) throw new Error(CAMPAIGN_LEFT);
      return launch;
    },
    setIsLaunching,
    checkpoint: async (receipt, resync) => {
      if (!receipt.encounterId)
        throw new Error('Mission launch returned no encounter id.');
      if (
        !isHere() ||
        !(await useCampaignPersistenceStore
          .getState()
          .loadCampaign(campaign.id))
      ) {
        throw new CoopMissionCheckpointConflict(
          resync
            ? 'Campaign resync failed. Resync and retry the checkpoint.'
            : 'Could not refresh the campaign. Retry the checkpoint.',
        );
      }
      const current = store.getState().campaign;
      if (
        !current ||
        current.id !== campaign.id ||
        current.coopSession?.mode !== 'host' ||
        getCoopMatchId(current.coopSession) !== matchId
      ) {
        throw new Error(
          'The campaign session changed. Return to this mission before retrying.',
        );
      }
      try {
        const { encounterId } = receipt;
        await syncLaunchedMission({
          store,
          isHere,
          change: ({ missions: open }) => {
            const mission = open.get(missionKey);
            if (!mission)
              throw new Error(
                'The mission is no longer available. Resync the campaign before retrying the checkpoint.',
              );
            return withLaunchedEncounter(mission, encounterId, battle?.id);
          },
        });
      } catch (error) {
        if (useCampaignPersistenceStore.getState().saveState === 'conflict') {
          throw new CoopMissionCheckpointConflict(
            'Campaign changed on another client. Resync and retry the checkpoint; the mission will not launch again.',
          );
        }
        throw error;
      }
    },
    navigate: async (receipt) => {
      if (!input.settle) {
        if (!isHere() || input.left.aborted) return;
        return router.push(
          // The host is the game master: from command HQ they watch the battle.
          coopDestination(campaign.id, missionKey, true, receipt),
        );
      }
      if (!receipt.missionMatchId)
        throw new Error('Mission launch returned no match id.');
      await requestCoopSettlement(matchId, receipt.missionMatchId);
      if (!isHere() || input.left.aborted) return;
      // The mission's card shows how far the server is.
      return router.push(
        `/gameplay/campaigns/${encodeURIComponent(campaign.id)}/missions`,
      );
    },
  });
  if (outcome.kind === 'failed') {
    if (outcome.error instanceof CoopReinforcementsRolled) {
      if (
        isHere() &&
        (await useCampaignPersistenceStore.getState().loadCampaign(campaign.id))
      )
        input.onReinforcementsRolled?.(outcome.error.forces);
      else
        setLaunchError(
          'The reinforcements have rolled, but the campaign could not be read. Reload the page to see the results.',
        );
    } else if (outcome.error instanceof CoopMissionLaunchRefusal) {
      setLaunchError(coopMissionFailureText(outcome.error.message));
    } else surfacePageLaunchFailure(outcome.error, setLaunchError, isHere);
  } else if (outcome.kind === 'complete') {
    setLaunchError(null);
    input.onLaunched?.();
  } else
    setLaunchError(
      'The server has not answered the last launch yet. Try again in a moment.',
    );
}
