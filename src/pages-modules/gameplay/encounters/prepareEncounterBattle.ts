/**
 * Inputs shared by an actual launch and its Quick Resolve forecast. Only
 * launch may attach campaign identifiers, commit or publish the result.
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/simulation-system/spec.md
 */
import type { IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameConfig } from '@/types/gameplay';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';
import type { IPilot } from '@/types/pilot';

import { createGridFromTerrainPreset } from '@/engine/GameEngine.helpers';
import { withCampaignConditions } from '@/lib/campaign/battle/battleCondition';
import {
  buildPreparedBattleData,
  getAssignedUnitIds,
} from '@/lib/gameplay/preBattleSessionBuilder';
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import { settleQueuedBattles } from '@/stores/campaign/settleQueuedBattles';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import type { IResolvedLaunchCampaign } from './preBattleLaunchLinkage';

import { linkedCampaignRoster } from './linkedCampaignRoster';

export type EncounterBattleConfig = Pick<
  IGameConfig,
  'mapRadius' | 'turnLimit' | 'victoryConditions' | 'optionalRules'
>;

interface IEncounterBattleInput {
  readonly playerForce: IForce;
  readonly opponentForce: IForce;
  readonly pilots: readonly IPilot[];
  readonly resolved: IResolvedLaunchCampaign;
  readonly reviewedRules: (campaignId: string) => RecordedHouseRules;
  readonly gameConfig?: EncounterBattleConfig;
  readonly mapConfig?: IMapConfiguration;
}

interface IPreparedEncounterBattle {
  readonly roster: Awaited<ReturnType<typeof linkedCampaignRoster>>;
  readonly prepared: Awaited<ReturnType<typeof buildPreparedBattleData>>;
  readonly engineConfig: Partial<EncounterBattleConfig> & {
    readonly mapRadius: number;
    readonly houseRules?: RecordedHouseRules;
    readonly grid: ReturnType<typeof createGridFromTerrainPreset>;
  };
}

export async function prepareEncounterBattle({
  playerForce,
  opponentForce,
  pilots,
  resolved,
  reviewedRules,
  gameConfig,
  mapConfig,
}: IEncounterBattleInput): Promise<IPreparedEncounterBattle> {
  if (resolved.conflict)
    throw new Error('The encounter forces belong to different campaigns.');
  if (
    !getAssignedUnitIds(playerForce).length ||
    !getAssignedUnitIds(opponentForce).length
  )
    throw new Error('Both forces need at least one unit assigned');

  // Validate the selection before any asynchronous catalog or roster reads.
  const { campaignId } = resolved;
  const houseRules = campaignId ? reviewedRules(campaignId) : undefined;
  // A linked roster means that campaign is the live one, so its records say
  // what each unit has left, once its finished battles are on them.
  const roster = await linkedCampaignRoster(resolved, playerForce);
  if (roster) await settleQueuedBattles();
  const prepared = await buildPreparedBattleData({
    playerForce,
    opponentForce,
    pilots,
    campaignRoster: roster,
    readCampaignDesign: campaignId
      ? (unit) => fetchAssignedDesign(campaignId, unit)
      : undefined,
  });
  if (!prepared.playerAdapted.length || !prepared.opponentAdapted.length)
    throw new Error('Failed to load unit data for one or both forces');

  // The forecast starts from the same damage as the battle.
  const gameUnits = roster
    ? withCampaignConditions(
        prepared,
        getCampaignStore().getState().campaign?.unitCombatStates,
        useCampaignRosterStore.getState().pilots,
      )
    : prepared.gameUnits;

  const mapRadius = gameConfig?.mapRadius ?? mapConfig?.radius ?? 7;
  return {
    roster,
    prepared: { ...prepared, gameUnits },
    engineConfig: {
      ...(houseRules ? { houseRules } : {}),
      mapRadius,
      turnLimit: gameConfig?.turnLimit,
      victoryConditions:
        gameConfig?.victoryConditions &&
        Object.freeze([...gameConfig.victoryConditions]),
      optionalRules:
        gameConfig?.optionalRules &&
        Object.freeze([...gameConfig.optionalRules]),
      grid: createGridFromTerrainPreset(mapRadius, mapConfig?.terrain),
    },
  };
}
