/** Launching a mission of a solo campaign. */
import type { OnSilent } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.api';
import type { AssignedForceUnit } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits';
import type { IMadeMissionMap } from '@/lib/campaign/encounter/missionBoard';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IMission } from '@/types/campaign/Mission';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  ALREADY_FOUGHT,
  battleToFight,
  ownEncounters,
  keepReinforcements,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import { withInterceptions } from '@/lib/campaign/contracts/interception';
import { campaignJsonEquals } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { rosterUnitsToForceUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits';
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
import { loadStarMap } from '@/lib/starmap/starMap';
import { untilLaunchesStored } from '@/pages-modules/gameplay/encounters/launchesBeingStored';
import { commandRoster } from '@/stores/campaign/campaignForceActions';
import { deliverKeptBattles } from '@/stores/campaign/campaignKeptBattles';
import { whileStaying } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { getAllUnits } from '@/types/campaign/Force';
import { contractBattleIds, isContract } from '@/types/campaign/Mission';

import type { ILaunchMissionInput } from './missionLaunchPage.launch';

import { syncLaunchedMission } from './missionLaunchPage.checkpoint';
import {
  requirePilotRecords,
  requireReadyUnits,
  requireVisit,
  surfacePageLaunchFailure,
} from './missionLaunchPage.guards';
import { withLaunchedEncounter } from './missionLaunchPage.helpers';
import { sayAboutTheMap } from './missionLaunchPage.site';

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
  map,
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

    // Now, not after a wait: the refusal shown by then is another launch's.
    useCampaignPersistenceStore.getState().clearLaunchConflict();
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
      map,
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

/** A contract the game cannot read must not become an open engagement. */
function requireReadableContract(mission: IMission | undefined): void {
  if (mission && isContract(mission) && isContractInert(mission))
    throw new Error(
      'MekStation cannot read the rules of this contract. The battle cannot start.',
    );
}

/** The battle to fight; throws when its result only waits to be applied. */
function unfoughtBattle({
  campaign,
  missionKey,
  battleKey,
  store,
}: Omit<SoloLaunch, 'isHere'>) {
  const mission = campaign.missions.get(missionKey);
  requireReadableContract(mission);
  const battle = battleToFight(mission, battleKey);
  if (battle && waitingResult(battle, store.getState().pendingBattleOutcomes))
    throw new Error(ALREADY_FOUGHT);
  return battle;
}

/** What a launch prepares a battle from, besides the units that are sent. */
function battleBasis(
  campaign: ICampaign,
  missionKey: string,
  battle: IContractBattle | undefined,
): unknown {
  const mission = campaign.missions.get(missionKey);
  if (!battle)
    return [
      mission?.status,
      // The enemy is drawn by how often the mission was fought before.
      contractBattleIds(mission),
      lostBattleIds(campaign),
      ownEncounters(mission),
    ];
  return [
    mission?.status,
    mission &&
      isContract(mission) &&
      mission.battles?.find(({ id }) => id === battle.id),
  ];
}

/**
 * The mission as it is on the `open` campaign now, with all that changed since
 * the click. Throws when what the battle was prepared from is another by now:
 * it was fought, declined, ended, removed, or launched elsewhere.
 */
function missionAsLaunched(
  { campaign, missionKey, store }: SoloLaunch,
  battle: IContractBattle | undefined,
  open: ICampaign,
): IMission {
  if (battle && waitingResult(battle, store.getState().pendingBattleOutcomes))
    throw new Error(ALREADY_FOUGHT);
  const mission = open.missions.get(missionKey);
  requireReadableContract(mission);
  if (
    !mission ||
    !campaignJsonEquals(
      battleBasis(campaign, missionKey, battle),
      battleBasis(open, missionKey, battle),
    )
  )
    throw new Error(
      'This mission changed while its battle was being prepared. Check it, then launch again.',
    );
  return mission;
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
  // A force caught on its way fights at a site near this one.
  if (battle.site) await loadStarMap();
  const rolled = withReinforcementRolls(battle, terms, sent);
  await syncLaunchedMission({
    store,
    isHere,
    change: (open) =>
      withInterceptions(
        keepReinforcements(missionAsLaunched(launch, battle, open), rolled),
        rolled,
        open,
      ),
    changeRoster: () =>
      useCampaignRosterStore.getState().applyPilotPatches(
        evasionFatigue(
          campaign,
          forces.filter((force) => rolled.reinforcements?.[force]?.evaded),
          commandRoster(),
        ),
      ),
  });
  return forces;
}

/** The units a solo launch sends to a battle. */
export interface ISoloForce {
  readonly campaign: ICampaign;
  readonly missionKey: string;
  readonly battle: IContractBattle;
  readonly rosterUnits: readonly IRosterUnitProjection[];
}

/** When the units sent arrive; nobody is late without the battle's terms. */
const soloArrivals = async (
  terms: ReturnType<typeof reinforcementTerms>,
  rosterUnits: readonly IRosterUnitProjection[],
) =>
  missionArrivals(
    terms,
    rosterUnits.map(({ unitId }) => unitId),
    await readArrivalSpeeds(reinforcementsAmong(terms, rosterUnits)),
  );

/** The units as the launch puts them into the force of its encounter. */
export const soloForceUnits = async ({
  campaign,
  missionKey,
  battle,
  rosterUnits,
}: ISoloForce): Promise<readonly AssignedForceUnit[]> =>
  rosterUnitsToForceUnits(
    rosterUnits,
    await soloArrivals(
      reinforcementTerms(campaign, missionKey, battle, commandRoster()),
      rosterUnits,
    ),
  );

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
  map,
  left,
  ...launch
}: SoloLaunch & {
  /** The map the player was shown; without it the launch makes one. */
  readonly map?: IMadeMissionMap;
  readonly onSilent: OnSilent;
  readonly left: AbortSignal;
}): Promise<string> {
  const { campaign, missionKey, readinessProjection, store, isHere } = launch;
  // A battle that ended while its campaign was closed is not fought again, nor
  // is one whose launch the server has not answered yet.
  const { encounterId: earlier } =
    battleToFight(campaign.missions.get(missionKey), launch.battleKey) ?? {};
  if (earlier) {
    await untilLaunchesStored(campaign.id, earlier);
    await deliverKeptBattles(campaign.id, earlier);
  }
  await requirePilotRecords();
  const rosterUnits = selectedRosterUnitsForLaunch(readinessProjection);
  const catalog = await fetchCanonicalCatalogSnapshot();
  const assignedDesigns = await readLaunchAssignedDesigns(
    campaign.id,
    rosterUnits,
  );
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
    arrivals: await soloArrivals(terms, rosterUnits),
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
    map,
    left,
  });
  // Before the save: launched again after a failed one, it is not made again.
  sayAboutTheMap(result.mapNote);
  await syncLaunchedMission({
    store,
    isHere,
    withdraw: result.withdraw,
    change: (open) => {
      const mission = missionAsLaunched(launch, battle, open);
      requireReadyUnits(
        rosterUnits,
        campaign,
        open,
        launchHead.readinessAuthority,
      );
      return withLaunchedEncounter(
        battle
          ? keepReinforcements(
              mission,
              withReinforcementRolls(
                battle,
                terms,
                rosterUnits.map(({ unitId }) => unitId),
              ),
            )
          : mission,
        result.encounterId,
        battle?.id,
      );
    },
  });
  return result.encounterId;
}
