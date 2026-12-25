import type { NextRouter } from 'next/router';

import type { ICoopForceContribution } from '@/lib/campaign/coop/composeCoopEncounter';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { CoopParticipationChoice } from '@/types/campaign/CoopCampaign';

import { unstartedContractRefusal } from '@/lib/campaign/contracts/contractArrival';
import {
  ALREADY_FOUGHT,
  battleToFight,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import {
  CoopMissionCheckpointConflict,
  CoopMissionLaunchRefusal,
  runCoopMissionLaunch,
  hasCoopSession,
  type CoopCampaign,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { requestCoopSettlement } from '@/lib/campaign/coop/requestCoopSettlement';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import {
  missionArrivals,
  readArrivalSpeeds,
  reinforcementsAmong,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';
import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import {
  classifyLaunchFailure,
  resolveLaunchForces,
} from '@/lib/campaign/encounter/requestLaunchAuthority';
import { readLaunchAssignedDesigns } from '@/lib/campaign/readiness/assignedDesignAdmission';
import { fetchCanonicalCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { selectedRosterUnitsForLaunch } from '@/lib/campaign/readiness/missionReadinessProjection';
import { buildEncounterPreBattleHref } from '@/lib/encounters/encounterRouteIdentity';
import { commandRoster } from '@/stores/campaign/campaignForceActions';
import { syncCampaignPilotRecords } from '@/stores/campaign/campaignPilotRecords';
import { withRoomAdvice } from '@/stores/campaign/campaignStorageFull';
import {
  recordCoopMissionOutcome,
  recordFinishedCoopMissions,
} from '@/stores/campaign/coopMissionOutcomes';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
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
  /** Co-op: what the battle hides, a value of the Hidden Information options. */
  readonly hidden?: string;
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
}

export interface ICoopLaunchMissionInput extends ILaunchMissionInput {
  readonly campaign: CoopCampaign;
  readonly missionKey: string;
  readonly matchId: string;
  readonly contributions: readonly ICoopForceContribution[];
}

interface ISinglePlayerLaunchMissionInput extends ILaunchMissionInput {
  readonly campaign: ICampaign;
  readonly campaignKey: string;
  readonly missionKey: string;
}

export async function launchMissionFromPage(
  input: ILaunchMissionInput,
): Promise<void> {
  if (!input.campaignKey || !input.missionKey) {
    return;
  }

  if (hasCoopSession(input.campaign)) {
    if (input.campaign.coopSession.mode === 'guest') {
      await joinRecordedCoopMission(input).catch((error: unknown) =>
        surfacePageLaunchFailure(error, input.setLaunchError),
      );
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

/**
 * Surface a launch failure as the dashboard's typed conflict or a message.
 *
 * Why: a stale head must reach `reportLaunchConflict` so the existing
 * dashboard card can render it. Folding it into a bare string would hide
 * the resync action.
 */
function surfacePageLaunchFailure(
  error: unknown,
  setLaunchError: (error: string | null) => void,
): void {
  const failure = classifyLaunchFailure(error);
  if (failure.kind === 'conflict') {
    useCampaignPersistenceStore
      .getState()
      .reportLaunchConflict(failure.conflict);
    setLaunchError(
      `Launch refused (${failure.conflict.code}): the campaign has moved on to revision ${failure.conflict.activeHead.revision}.`,
    );
    return;
  }
  setLaunchError(withRoomAdvice(failure.message));
}

/** A battle reads skills from the pilot records, so recruits must be there. */
async function requirePilotRecords(): Promise<void> {
  if (!(await syncCampaignPilotRecords()))
    throw new Error(
      'The pilot records could not be updated, so nobody was sent out. Try again.',
    );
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
  // A contract holds several battles. The last one must be on it before the
  // next launch, which would otherwise reopen the finished battle.
  if (isStagedContract(campaign.missions.get(missionKey))) {
    try {
      await recordCoopMissionOutcome(campaign.id, missionKey);
    } catch (error) {
      surfacePageLaunchFailure(error, setLaunchError);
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
      // Another ground is another request. One that started already is found
      // on the server first.
      ...(input.ground ? [JSON.stringify(input.ground)] : []),
    ],
    prepare: async () => {
      // The server starts each unit from its saved record.
      await recordFinishedCoopMissions(missionKey);
      await requirePilotRecords();
      return prepareCoopMission(latest);
    },
    setIsLaunching,
    checkpoint: async (receipt, resync) => {
      if (!receipt.encounterId)
        throw new Error('Mission launch returned no encounter id.');
      if (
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
        await syncLaunchedMission(
          current,
          missionKey,
          receipt.encounterId,
          store,
          battle?.id,
        );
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
      if (!input.settle)
        return router.push(
          // The host is the game master: from command HQ they watch the battle.
          coopDestination(campaign.id, missionKey, true, receipt),
        );
      if (!receipt.missionMatchId)
        throw new Error('Mission launch returned no match id.');
      await requestCoopSettlement(matchId, receipt.missionMatchId);
      // The mission's card shows how far the server is.
      return router.push(
        `/gameplay/campaigns/${encodeURIComponent(campaign.id)}/missions`,
      );
    },
  });
  if (outcome.kind === 'failed') {
    if (outcome.error instanceof CoopMissionLaunchRefusal) {
      setLaunchError(coopMissionFailureText(outcome.error.message));
    } else surfacePageLaunchFailure(outcome.error, setLaunchError);
  } else if (outcome.kind === 'complete') {
    setLaunchError(null);
    input.onLaunched?.();
  }
}

async function launchSinglePlayerMissionFromPage({
  campaign,
  campaignKey,
  missionKey,
  battleKey,
  readinessProjection,
  router,
  setIsLaunching,
  setLaunchError,
  store,
}: ISinglePlayerLaunchMissionInput): Promise<void> {
  setIsLaunching(true);
  setLaunchError(null);

  try {
    if (!readinessProjection.canLaunch) {
      setLaunchError(
        readinessProjection.unresolvedBlockers
          .map((reason) => reason.message)
          .join(' '),
      );
      return;
    }

    const encounterId = await prepareSoloMissionEncounter({
      campaign,
      missionKey,
      battleKey,
      readinessProjection,
      store,
    });
    await router.push(
      buildEncounterPreBattleHref(encounterId, {
        campaignId: campaignKey,
        missionId: missionKey,
      }),
    );
  } catch (error) {
    surfacePageLaunchFailure(error, setLaunchError);
  } finally {
    setIsLaunching(false);
  }
}

/**
 * Opens the encounter a single-player mission is fought in, with both forces,
 * and saves its link on the campaign. Throws when the launch is refused.
 */
export async function prepareSoloMissionEncounter({
  campaign,
  missionKey,
  battleKey,
  readinessProjection,
  store,
}: Pick<
  ISinglePlayerLaunchMissionInput,
  'campaign' | 'missionKey' | 'battleKey' | 'readinessProjection' | 'store'
>): Promise<string> {
  await requirePilotRecords();
  const rosterUnits = selectedRosterUnitsForLaunch(readinessProjection);
  const catalog = await fetchCanonicalCatalogSnapshot();
  const assignedDesigns = await readLaunchAssignedDesigns(
    campaign.id,
    rosterUnits,
  );
  useCampaignPersistenceStore.getState().clearLaunchConflict();
  const launchHead = await readCampaignLaunchHead(campaign.id);
  const ownedForces = await resolveLaunchForces({
    campaignId: campaign.id,
    missionId: missionKey,
    launchHead,
  });
  const battle = battleToFight(campaign.missions.get(missionKey), battleKey);
  if (battle && waitingResult(battle, store.getState().pendingBattleOutcomes))
    throw new Error(ALREADY_FOUGHT);
  const { pilots, units } = useCampaignRosterStore.getState();
  const terms = reinforcementTerms(
    campaign,
    missionKey,
    battle,
    commandRoster(),
  );
  const result = await materializeCampaignMissionEncounter({
    campaign,
    missionId: missionKey,
    battle,
    rosterUnits,
    arrivals: missionArrivals(
      terms,
      rosterUnits.map(({ unitId }) => unitId),
      await readArrivalSpeeds(reinforcementsAmong(terms, rosterUnits)),
    ),
    readinessContext: {
      campaign,
      pilots,
      rosterUnits: units,
      authority: launchHead.readinessAuthority,
    },
    catalog,
    assignedDesigns,
    ...(ownedForces === undefined ? {} : { ownedForces }),
  });
  await syncLaunchedMission(
    campaign,
    missionKey,
    result.encounterId,
    store,
    battle?.id,
  );
  return result.encounterId;
}
