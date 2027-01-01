/**
 * The encounter a mission already has and its next launch opens again. The
 * launch and the page before it both ask here, so the page shows the map that
 * is fought on, also one the player edited.
 *
 * @module lib/campaign/encounter/reusableEncounter
 */
import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IEncounter, IMapConfiguration } from '@/types/encounter';

import { encounterPath } from '@/services/encounter/encounterApiPath';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { contractBattleIds } from '@/types/campaign/Mission';
import { logger } from '@/utils/logger';

import type { AssignedForceUnit } from './materializeCampaignMissionEncounter.forceUnits';

import { isBattleEncounter } from '../contracts/contractBattles';
import {
  encounterExists,
  encounterFieldsUnits,
  encounterWasFought,
  type FetchImpl,
  readApiJson,
  validateExistingEncounter,
} from './materializeCampaignMissionEncounter.api';
import { loadGenerator } from './missionBoard';

interface IReuse {
  readonly campaign: Pick<ICampaign, 'id' | 'missions'> &
    Partial<Pick<ICampaign, 'battleCorrections'>>;
  readonly missionId: string;
  readonly battle?: IContractBattle;
  /** The units the player sends, with the turns they arrive. */
  readonly units: readonly AssignedForceUnit[];
  readonly fetchImpl?: FetchImpl;
}

/**
 * The encounter a launch with these units opens again; undefined when it makes
 * a new one. Only reads.
 */
export async function reusableEncounter({
  campaign,
  missionId,
  battle,
  units,
  fetchImpl = fetch,
}: IReuse): Promise<string | undefined> {
  const mission = campaign.missions.get(missionId);
  const fought = [...contractBattleIds(mission), ...lostBattleIds(campaign)];
  // A battle opens its own encounter, never one that belongs to another.
  const reusable = battle
    ? battle.encounterId
      ? [battle.encounterId]
      : []
    : (mission?.scenarioIds ?? []).filter(
        (id) => !isBattleEncounter(mission, id),
      );
  for (const scenarioId of reusable) {
    if (!(await encounterExists(scenarioId, fetchImpl))) continue;
    if (await encounterWasFought(scenarioId, fought, fetchImpl)) continue;
    const validation = await validateExistingEncounter(scenarioId, fetchImpl);
    if (!validation.valid) {
      logger.diagnostic({
        level: 'warn',
        service: 'campaign-encounter-materializer',
        event: 'campaign_mission_encounter_reuse_rejected',
        message:
          'Skipped an existing campaign mission encounter that is not launch-ready.',
        entityIds: {
          campaignId: campaign.id,
          missionId,
          encounterId: scenarioId,
        },
        metadata: {
          validationErrors: validation.errors,
          validationWarnings: validation.warnings,
        },
      });
      continue;
    }
    if (await encounterFieldsUnits(scenarioId, units, fetchImpl))
      return scenarioId;
  }
  return undefined;
}

/** The map of an encounter that is opened again. */
export interface IStoredMissionMap {
  readonly mapConfig: IMapConfiguration;
  /** Absent where the map is no longer the one made for the battle's site. */
  readonly origin?: IBattlefieldOrigin;
}

/**
 * The map the launch of `battle` with these units opens again, as the player
 * left it; undefined when the launch makes a new one.
 */
export async function storedMissionMap({
  fetchImpl = fetch,
  ...asked
}: IReuse & { readonly battle: IContractBattle }): Promise<
  IStoredMissionMap | undefined
> {
  const encounterId = await reusableEncounter({ fetchImpl, ...asked });
  if (!encounterId) return undefined;
  const { encounter } = await readApiJson<{
    readonly encounter: Pick<IEncounter, 'mapConfig'>;
  }>(
    await fetchImpl(encounterPath(encounterId)),
    'Failed to read existing encounter',
  );
  const { mapConfig } = encounter;
  const { site } = asked.battle;
  if (!mapConfig.board || !mapConfig.origin || !site) return { mapConfig };
  const { isMapOfSite } = await loadGenerator();
  return {
    mapConfig,
    ...(isMapOfSite(mapConfig.board, mapConfig.origin, site) && {
      origin: mapConfig.origin,
    }),
  };
}
