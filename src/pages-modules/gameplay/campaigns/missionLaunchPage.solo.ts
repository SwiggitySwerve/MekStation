/** Launching a mission of a solo campaign. */
import type { OnSilent } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.api';
import type { AssignedForceUnit } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits';
import type { IMadeMissionMap } from '@/lib/campaign/encounter/missionBoard';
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
import { commandRoster } from '@/stores/campaign/campaignForceActions';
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
  surfacePageLaunchFailure,
} from './missionLaunchPage.guards';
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
    if (!left.aborted) surfacePageLaunchFailure(error, setLaunchError);
  } finally {
    setIsLaunching(false);
  }
}

type SoloLaunch = Pick<
  ISinglePlayerLaunchMissionInput,
  'campaign' | 'missionKey' | 'battleKey' | 'readinessProjection' | 'store'
>;

/** The battle to fight; throws when its result only waits to be applied. */
function unfoughtBattle({
  campaign,
  missionKey,
  battleKey,
  store,
}: SoloLaunch) {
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
  const { campaign, missionKey, readinessProjection, store } = launch;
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
  const tired = evasionFatigue(
    campaign,
    forces.filter((force) => rolled.reinforcements?.[force]?.evaded),
    commandRoster(),
  );
  // With a full browser storage the save below still keeps both.
  writeIfRoom(() => useCampaignRosterStore.getState().applyPilotPatches(tired));
  await saveSoloMission(
    campaign,
    withInterceptions(keepReinforcements(mission, rolled), rolled, campaign),
    store,
  );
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
 * and saves its link on the campaign. Throws when the launch is refused, and
 * when `left` is aborted while the server does not answer.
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
  const { campaign, missionKey, readinessProjection, store } = launch;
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
  sayAboutTheMap(result.mapNote);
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
    battle?.id,
  );
  return result.encounterId;
}
