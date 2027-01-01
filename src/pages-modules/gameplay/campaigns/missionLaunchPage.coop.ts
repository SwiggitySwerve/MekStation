import type {
  CoopMissionLaunchReceipt,
  CoopMissionLaunchOperation,
} from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { battleToFight } from '@/lib/campaign/contracts/contractBattles';
import { readRecordedCoopEncounter } from '@/lib/campaign/coop/coopMissionLaunchAttempt';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { battleOnGround } from '@/lib/campaign/scenario/battleOnGround';
import { buildEncounterDetailHref } from '@/lib/encounters/encounterRouteIdentity';
import { loadStarMap } from '@/lib/starmap/starMap';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { contractBattleIds } from '@/types/campaign/Mission';
import {
  hiddenInformationOf,
  hidesInformation,
} from '@/utils/gameplay/hiddenInformation';

import type {
  ILaunchMissionInput,
  ICoopLaunchMissionInput,
} from './missionLaunchPage.launch';

import { buildLaunchEncounter, unitsOnMap } from './missionLaunchPage.helpers';
import { launchOnItsSite } from './missionLaunchPage.site';

export function coopDestination(
  campaignId: string,
  missionId: string,
  showsBattle: boolean,
  receipt: Pick<CoopMissionLaunchReceipt, 'encounterId'>,
): string {
  if (!showsBattle) return `/gameplay/campaigns/${campaignId}`;
  if (!receipt.encounterId)
    throw new Error('The host has not recorded this mission yet.');
  return buildEncounterDetailHref(receipt.encounterId, {
    campaignId,
    missionId,
  });
}

export async function joinRecordedCoopMission(
  input: ILaunchMissionInput,
): Promise<void> {
  const {
    campaign,
    missionKey,
    store,
    router,
    localChoice,
    setIsLaunching,
    setLaunchError,
  } = input;
  if (!campaign || !missionKey) return;
  setIsLaunching(true);
  setLaunchError(null);
  try {
    if (
      !(await useCampaignPersistenceStore.getState().loadCampaign(campaign.id))
    ) {
      throw new Error('Could not refresh the host mission. Try again.');
    }
    const current = store.getState().campaign;
    if (
      !current ||
      current.id !== campaign.id ||
      current.coopSession?.mode !== 'guest' ||
      getCoopMatchId(current.coopSession) !==
        getCoopMatchId(campaign.coopSession)
    ) {
      throw new Error(
        'The campaign session changed. Reopen this mission to join.',
      );
    }
    const encounterId =
      localChoice === 'deploy'
        ? await readRecordedCoopEncounter(
            current.missions.get(missionKey)?.scenarioIds ?? [],
            undefined,
            [
              ...contractBattleIds(current.missions.get(missionKey)),
              ...lostBattleIds(current),
            ],
          )
        : null;
    const navigated = await router.push(
      coopDestination(campaign.id, missionKey, localChoice === 'deploy', {
        encounterId: encounterId ?? undefined,
      }),
    );
    if (navigated === false)
      throw new Error('Navigation was cancelled. Retry to join the mission.');
  } finally {
    setIsLaunching(false);
  }
}

/** The battle to launch, as the page shows it: on the ground the host chose. */
async function battleOfLaunch({
  campaign,
  missionKey,
  battleKey,
  ground,
}: ICoopLaunchMissionInput): Promise<IContractBattle | undefined> {
  const mission = campaign.missions.get(missionKey);
  const offered = battleToFight(mission, battleKey);
  if (!offered || !mission?.systemId || !ground || !('climate' in ground))
    return offered;
  await loadStarMap();
  const { battle, refused } = battleOnGround(offered, mission.systemId, ground);
  if (refused) throw new Error(refused);
  return battle;
}

export async function prepareCoopMission(
  input: ICoopLaunchMissionInput,
): Promise<CoopMissionLaunchOperation> {
  const { campaign, missionKey, matchId, store, contributions } = input;
  const { launchCoopMission, prepareCoopMissionLaunch } =
    await import('@/lib/campaign/coop/launchCoopMission');
  useCampaignPersistenceStore.getState().clearLaunchConflict();
  // The browser's co-op session knows no design references; the roster does.
  const roster = useCampaignRosterStore.getState();
  const units = contributions
    .filter(({ participation }) => participation === 'deploy')
    .reduce((sum, { force }) => sum + force.unitIds.length, 0);
  const battle = await battleOfLaunch(input);
  return prepareCoopMissionLaunch({
    campaign,
    missionKey,
    matchId,
    encounter: buildLaunchEncounter(
      campaign,
      missionKey,
      battle,
      input.ground,
      units,
    ),
    contributions,
    selectedUnits: roster.units,
    roster,
    launch:
      battle?.site && (!input.ground || 'climate' in input.ground)
        ? launchOnItsSite(
            launchCoopMission,
            battle,
            unitsOnMap(battle, units),
            {
              hidden: hidesInformation({ hiddenInformation: input.hidden }),
              map: input.map,
            },
          )
        : launchCoopMission,
    forcesArriveLater: input.forcesArriveLater,
    ...(input.hidden && { hidden: hiddenInformationOf(input.hidden) }),
    beforeLaunch: () => {
      if (store.getState().dayAdvanceInFlight)
        throw new Error(
          'The campaign clock is advancing. Try again in a moment.',
        );
      const current = store.getState().campaign;
      if (
        current &&
        (current.id !== campaign.id ||
          current.coopSession?.mode !== 'host' ||
          getCoopMatchId(current.coopSession) !== matchId)
      )
        throw new Error('The campaign session changed. Reopen this mission.');
    },
  });
}
