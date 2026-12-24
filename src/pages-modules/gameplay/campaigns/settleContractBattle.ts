/**
 * Settles a contract battle without playing it: the Mission Launch page's
 * default deployment from the force assigned to the battle, then the
 * pre-battle page's auto-resolve launch.
 */
import type { IPreBattleLaunchOptions } from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { selectRepairBay } from '@/lib/campaign/bays/campaignBaySelectors';
import { buildPreBattleLaunchLinkage } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import { readLaunchAssignedDesigns } from '@/lib/campaign/readiness/assignedDesignAdmission';
import { fetchCanonicalCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  buildMissionReadinessProjection,
  type IMissionReadinessProjection,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import { readReadinessAuthority } from '@/lib/campaign/readiness/useReadinessAuthority';
import { fetchEncounterPreview } from '@/services/encounter/encounterRulePreview';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePilotStore } from '@/stores/usePilotStore';

import { prepareSoloMissionEncounter } from './missionLaunchPage.launch';

/** Who of the battle's assigned force the launch page would send by default. */
async function assignedDeployment(
  campaign: ICampaign,
  missionId: string,
  battle: IContractBattle,
): Promise<IMissionReadinessProjection> {
  const force = campaign.forces.get(battle.forceId);
  const { units, pilots } = useCampaignRosterStore.getState();
  const assigned = units.filter((unit) => force?.unitIds.includes(unit.unitId));
  const [catalog, assignedDesigns, authority] = await Promise.all([
    fetchCanonicalCatalogSnapshot(),
    readLaunchAssignedDesigns(campaign.id, assigned),
    readReadinessAuthority(campaign.id),
  ]);
  const projection = buildMissionReadinessProjection({
    campaignId: campaign.id,
    mission: campaign.missions.get(missionId),
    units: assigned,
    pilots,
    campaign,
    authority,
    catalog,
    assignedDesigns,
    repairBay: selectRepairBay(campaign),
  });
  if (projection.selectedUnits.length === 0) {
    const reasons = projection.units.flatMap((unit) =>
      unit.reasons
        .filter((reason) => reason.severity === 'blocker')
        .map((reason) => reason.message),
    );
    throw new Error(
      [`Nobody in ${force?.name ?? 'the assigned force'} can deploy.`]
        .concat(reasons)
        .join(' '),
    );
  }
  if (!projection.canLaunch)
    throw new Error(
      projection.unresolvedBlockers.map((reason) => reason.message).join(' '),
    );
  return projection;
}

export type SettlementLaunch = Omit<IPreBattleLaunchOptions, 'showToast'>;

/**
 * Opens the battle's encounter and gathers what the pre-battle page would
 * launch it with. Throws when nobody can be sent or the launch is refused.
 */
export async function prepareContractBattleSettlement({
  campaign,
  missionId,
  battle,
  router,
}: {
  readonly campaign: ICampaign;
  readonly missionId: string;
  readonly battle: IContractBattle;
  readonly router: IPreBattleLaunchOptions['router'];
}): Promise<SettlementLaunch> {
  const encounterId = await prepareSoloMissionEncounter({
    campaign,
    missionKey: missionId,
    battleKey: battle.id,
    readinessProjection: await assignedDeployment(campaign, missionId, battle),
    store: getCampaignStore(),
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
  const gameplay = useGameplayStore.getState();
  return {
    playerForce: forceOf(encounter.playerForce?.forceId),
    opponentForce: forceOf(encounter.opponentForce?.forceId),
    mapConfig: encounter.mapConfig,
    gameConfig: buildGameConfigFromEncounter(encounter, linkage),
    linkage,
    reviewedRules: await fetchEncounterPreview(
      encounterId,
      campaign.id,
      new AbortController().signal,
    ),
    pilots: usePilotStore.getState().pilots,
    router,
    setSession: gameplay.setSession,
    setInteractiveSession: gameplay.setInteractiveSession,
    setSpectatorMode: gameplay.setSpectatorMode,
    setIsResolving: () => undefined,
  };
}
