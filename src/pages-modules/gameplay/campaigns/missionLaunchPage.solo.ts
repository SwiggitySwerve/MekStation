/** Launching a mission of a solo campaign. */
import type { OnSilent } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.api';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  ALREADY_FOUGHT,
  battleToFight,
  keepReinforcements,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import { withInterceptions } from '@/lib/campaign/contracts/interception';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import {
  forcesToRoll,
  missionArrivals,
  readArrivalSpeeds,
  reinforcementsAmong,
  reinforcementTerms,
  withReinforcementRolls,
} from '@/lib/campaign/encounter/missionArrivals';
import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
import { resolveLaunchForces } from '@/lib/campaign/encounter/requestLaunchAuthority';
import { evasionFatigue } from '@/lib/campaign/fatigue/evasionFatigue';
import { readLaunchAssignedDesigns } from '@/lib/campaign/readiness/assignedDesignAdmission';
import { fetchCanonicalCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { selectedRosterUnitsForLaunch } from '@/lib/campaign/readiness/missionReadinessProjection';
import { buildEncounterPreBattleHref } from '@/lib/encounters/encounterRouteIdentity';
import { commandRoster } from '@/stores/campaign/campaignForceActions';
import { CAMPAIGN_LEFT, whileStaying } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { getAllUnits } from '@/types/campaign/Force';

import type { ILaunchMissionInput } from './missionLaunchPage.launch';

import {
  saveSoloMission,
  syncLaunchedMission,
} from './missionLaunchPage.checkpoint';
import {
  requirePilotRecords,
  requireVisit,
  surfacePageLaunchFailure,
} from './missionLaunchPage.guards';

interface ISinglePlayerLaunchMissionInput extends ILaunchMissionInput {
  readonly campaign: ICampaign;
  readonly campaignKey: string;
  readonly missionKey: string;
}

export async function launchSinglePlayerMissionFromPage({
  campaign,
  campaignKey,
  missionKey,
  battleKey,
  readinessProjection,
  router,
  setIsLaunching,
  setLaunchError,
  store,
  onReinforcementsRolled,
  left,
}: ISinglePlayerLaunchMissionInput): Promise<void> {
  const isHere = whileStaying(campaign.id);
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

    const rolled = await rollReinforcements({
      campaign,
      missionKey,
      battleKey,
      readinessProjection,
      store,
      isHere,
    });
    if (rolled.length > 0) {
      onReinforcementsRolled?.(rolled);
      return;
    }

    const encounterId = await prepareSoloMissionEncounter({
      campaign,
      missionKey,
      battleKey,
      readinessProjection,
      store,
      isHere,
      onSilent: setLaunchError,
      left,
    });
    if (left.aborted) return;
    await router.push(
      buildEncounterPreBattleHref(encounterId, {
        campaignId: campaignKey,
        missionId: missionKey,
      }),
    );
  } catch (error) {
    if (!left.aborted) surfacePageLaunchFailure(error, setLaunchError, isHere);
  } finally {
    setIsLaunching(false);
  }
}

type SoloLaunch = Pick<
  ISinglePlayerLaunchMissionInput,
  'campaign' | 'missionKey' | 'battleKey' | 'readinessProjection' | 'store'
> & {
  /** The visit the player launched in: `whileStaying`, taken at the click. */
  readonly isHere: () => boolean;
};

/** The battle to fight; throws when its result only waits to be applied. */
function unfoughtBattle({
  campaign,
  missionKey,
  battleKey,
  store,
}: Omit<SoloLaunch, 'isHere'>) {
  const battle = battleToFight(campaign.missions.get(missionKey), battleKey);
  if (battle && waitingResult(battle, store.getState().pendingBattleOutcomes))
    throw new Error(ALREADY_FOUGHT);
  return battle;
}

/**
 * Rolls for each force sent from elsewhere that has no result yet, and saves
 * the results before anything else happens, with the battle of a force that was
 * intercepted and the fatigue of one that got away. Returns the forces that
 * rolled.
 */
async function rollReinforcements(
  launch: SoloLaunch,
): Promise<readonly string[]> {
  const { campaign, missionKey, readinessProjection, store, isHere } = launch;
  const battle = unfoughtBattle(launch);
  const mission = campaign.missions.get(missionKey);
  const terms = reinforcementTerms(
    campaign,
    missionKey,
    battle,
    commandRoster(),
  );
  const sent = readinessProjection.selectedRosterUnitIds;
  const forces = terms ? forcesToRoll(terms, sent) : [];
  if (!mission || !battle || forces.length === 0) return [];
  const rolled = withReinforcementRolls(battle, terms, sent);
  const tired = evasionFatigue(
    campaign,
    forces.filter((force) => rolled.reinforcements?.[force]?.evaded),
    commandRoster(),
  );
  // The fatigue and the roll belong together, so neither without the other.
  requireVisit(isHere);
  // With a full browser storage the save below still keeps both.
  writeIfRoom(() => useCampaignRosterStore.getState().applyPilotPatches(tired));
  await saveSoloMission(
    campaign,
    withInterceptions(keepReinforcements(mission, rolled), rolled, campaign),
    store,
    isHere,
  );
  return forces;
}

/** The units of the battle's own lance that could fight in it today. */
function fitLanceOf(
  { forces }: ICampaign,
  { forceId }: IContractBattle,
  { units }: IMissionReadinessProjection,
): readonly IRosterUnitProjection[] {
  const force = forces.get(forceId);
  const lance = new Set(force && getAllUnits(force, forces));
  return units
    .filter(
      ({ unit, status }) => lance.has(unit.unitId) && status !== 'blocked',
    )
    .map(({ unit }) => unit);
}

/**
 * Opens the encounter a single-player mission is fought in, with both forces,
 * and saves its link on the campaign. Throws when the launch is refused, when
 * `left` is aborted while the server does not answer, and when the visit
 * `isHere` is over; what was created for the launch is then taken back.
 */
export async function prepareSoloMissionEncounter({
  onSilent,
  left,
  ...launch
}: SoloLaunch & {
  readonly onSilent: OnSilent;
  readonly left: AbortSignal;
}): Promise<string> {
  const { campaign, missionKey, readinessProjection, store, isHere } = launch;
  await requirePilotRecords();
  const rosterUnits = selectedRosterUnitsForLaunch(readinessProjection);
  const catalog = await fetchCanonicalCatalogSnapshot();
  const assignedDesigns = await readLaunchAssignedDesigns(
    campaign.id,
    rosterUnits,
  );
  requireVisit(isHere);
  useCampaignPersistenceStore.getState().clearLaunchConflict();
  const launchHead = await readCampaignLaunchHead(campaign.id);
  const ownedForces = await resolveLaunchForces({
    campaignId: campaign.id,
    missionId: missionKey,
    launchHead,
  });
  // The roster read next is the one of the open campaign.
  requireVisit(isHere);
  const battle = unfoughtBattle(launch);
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
    ownLance: battle && fitLanceOf(campaign, battle, readinessProjection),
    readinessContext: {
      campaign,
      pilots,
      rosterUnits: units,
      authority: launchHead.readinessAuthority,
    },
    catalog,
    assignedDesigns,
    ...(ownedForces === undefined ? {} : { ownedForces }),
    onSilent,
    left,
  });
  if (!isHere()) {
    await result.withdraw?.();
    throw new Error(CAMPAIGN_LEFT);
  }
  const mission = campaign.missions.get(missionKey);
  await syncLaunchedMission(
    mission && battle
      ? {
          ...campaign,
          missions: new Map(campaign.missions).set(
            missionKey,
            keepReinforcements(
              mission,
              withReinforcementRolls(
                battle,
                terms,
                rosterUnits.map(({ unitId }) => unitId),
              ),
            ),
          ),
        }
      : campaign,
    missionKey,
    result.encounterId,
    store,
    isHere,
    battle?.id,
  );
  return result.encounterId;
}
