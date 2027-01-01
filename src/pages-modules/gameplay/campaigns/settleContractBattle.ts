/**
 * Settles a contract battle without playing it: units of the force assigned to
 * the battle, chosen under the Mission Launch page's rules, then the
 * pre-battle page's auto-resolve launch.
 */
import type { IPreBattleLaunchOptions } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import {
  earlierLaunches,
  reinforcementTerms,
} from '@/lib/campaign/encounter/missionArrivals';
import { buildPreBattleLaunchLinkage } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import {
  harmfulBattleAir,
  readAirRefusals,
} from '@/lib/campaign/readiness/airReadiness';
import { readLaunchAssignedDesigns } from '@/lib/campaign/readiness/assignedDesignAdmission';
import { fetchCanonicalCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  buildMissionReadinessProjection,
  type IMissionReadinessProjection,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import { readReadinessAuthority } from '@/lib/campaign/readiness/useReadinessAuthority';
import { fetchEncounterPreview } from '@/services/encounter/encounterRulePreview';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { commandRoster } from '@/stores/campaign/campaignForceActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePilotStore } from '@/stores/usePilotStore';

import { requireSameSession, requireVisit } from './missionLaunchPage.guards';
import { prepareSoloMissionEncounter } from './missionLaunchPage.solo';
import { settlementRefusal } from './rosterUnitSelection';

/**
 * The launch page's readiness of the battle's force for one selection of its
 * units; without a selection, the page's default one.
 */
export type SettlementRoster = (
  selectedRosterUnitIds?: readonly string[],
) => IMissionReadinessProjection;

/**
 * Reads what the readiness of the battle's assigned force depends on, and of
 * the units an earlier launch sent to it that can still come.
 */
export async function readSettlementRoster(
  campaign: ICampaign,
  missionId: string,
  battle: IContractBattle,
): Promise<SettlementRoster> {
  // Who commands, and so when a late unit arrives, depends on their skills.
  await usePilotStore.getState().loadPilots();
  const force = campaign.forces.get(battle.forceId);
  const { units, pilots } = useCampaignRosterStore.getState();
  const own = battle.interceptedFrom?.unitIds ?? force?.unitIds ?? [];
  const sent = Object.values(battle.reinforcements ?? {}).flatMap(
    ({ unitIds }) => unitIds,
  );
  const terms = reinforcementTerms(
    campaign,
    missionId,
    battle,
    commandRoster(),
  );
  const { unreachable, committed } = earlierLaunches(
    terms,
    battle,
    new Set([...own, ...sent]),
  );
  const assigned = units.filter(
    ({ unitId }) =>
      own.includes(unitId) ||
      (terms && sent.includes(unitId) && !unreachable.has(unitId)),
  );
  const [catalog, assignedDesigns, authority, airRefusals] = await Promise.all([
    fetchCanonicalCatalogSnapshot(),
    readLaunchAssignedDesigns(campaign.id, assigned),
    readReadinessAuthority(campaign.id),
    readAirRefusals(assigned, harmfulBattleAir(battle)),
  ]);
  return (selectedRosterUnitIds) =>
    buildMissionReadinessProjection({
      campaignId: campaign.id,
      mission: campaign.missions.get(missionId),
      today: campaign.currentDate,
      units: assigned,
      pilots,
      campaign,
      authority,
      catalog,
      assignedDesigns,
      airRefusals,
      repairBay: selectRepairBay(campaign),
      selectedRosterUnitIds,
      present: terms?.present,
      unreachable,
      committed,
    });
}

export type SettlementLaunch = Omit<IPreBattleLaunchOptions, 'showToast'>;

/**
 * Opens the battle's encounter with the chosen units and gathers what the
 * pre-battle page would launch it with. The units are read again here: one that
 * can no longer go refuses the whole selection, and so does the launch. Throws
 * once the visit `isHere` is over or the campaign is hosted, so that nobody
 * fights the battle.
 */
export async function prepareContractBattleSettlement({
  campaign,
  missionId,
  battle,
  selectedRosterUnitIds,
  router,
  isHere,
  onSilent,
  left,
}: {
  readonly campaign: ICampaign;
  readonly missionId: string;
  readonly battle: IContractBattle;
  readonly selectedRosterUnitIds: readonly string[];
  readonly router: IPreBattleLaunchOptions['router'];
} & Pick<
  Parameters<typeof prepareSoloMissionEncounter>[0],
  'isHere' | 'onSilent' | 'left'
>): Promise<SettlementLaunch> {
  const roster = await readSettlementRoster(campaign, missionId, battle);
  const readinessProjection = roster(selectedRosterUnitIds);
  const refusal = settlementRefusal(
    readinessProjection,
    campaign.forces.get(battle.forceId)?.name,
  );
  if (refusal) throw new Error(refusal);
  const going = new Set(readinessProjection.selectedRosterUnitIds);
  if (selectedRosterUnitIds.some((unitId) => !going.has(unitId)))
    throw new Error(
      'The units that can go have changed. Check the list and settle again.',
    );
  const encounterId = await prepareSoloMissionEncounter({
    campaign,
    missionKey: missionId,
    battleKey: battle.id,
    readinessProjection,
    store: getCampaignStore(),
    isHere,
    onSilent,
    left,
  });
  await Promise.all([
    useEncounterStore.getState().loadEncounters(),
    useForceStore.getState().loadForces(),
    usePilotStore.getState().loadPilots(),
  ]);
  const encounter = useEncounterStore.getState().getEncounter(encounterId);
  if (!encounter) throw new Error('The battle could not be read back.');
  const forceOf = (id: string | undefined) =>
    useForceStore.getState().forces.find((force) => force.id === id);
  const linkage = buildPreBattleLaunchLinkage({
    encounter,
    campaignId: campaign.id,
    missionId,
  });
  const reviewedRules = await fetchEncounterPreview(
    encounterId,
    campaign.id,
    new AbortController().signal,
  );
  requireVisit(isHere);
  requireSameSession(campaign, getCampaignStore().getState().campaign!);
  const gameplay = useGameplayStore.getState();
  return {
    playerForce: forceOf(encounter.playerForce?.forceId),
    opponentForce: forceOf(encounter.opponentForce?.forceId),
    mapConfig: encounter.mapConfig,
    gameConfig: buildGameConfigFromEncounter(encounter, linkage),
    linkage,
    reviewedRules,
    pilots: usePilotStore.getState().pilots,
    router,
    setSession: gameplay.setSession,
    setInteractiveSession: gameplay.setInteractiveSession,
    setSpectatorMode: gameplay.setSpectatorMode,
    setIsResolving: () => undefined,
  };
}
