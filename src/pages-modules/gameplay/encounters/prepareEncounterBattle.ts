import type { IResolvedLaunchCampaign } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
/**
 * Inputs shared by an actual launch and its Quick Resolve forecast. Only
 * launch may attach campaign identifiers, commit or publish the result.
 */
import type { IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameConfig } from '@/types/gameplay';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';
import type { IPilot } from '@/types/pilot';

import {
  buildPreparedBattleData,
  getAssignedUnitIds,
} from '@/lib/battle-session/preBattleSessionBuilder';
import { withCampaignConditions } from '@/lib/campaign/battle/battleCondition';
import { encounterAllies } from '@/lib/campaign/contracts/contractBattles';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { withCrewSkills } from '@/lib/campaign/personnel/vehicleCrew';
import { deliverBeforeBattle } from '@/stores/campaign/campaignKeptBattles';
import { guardBattleCampaign } from '@/stores/campaign/openCampaignForBattle';
import { requireUnitsAsSent } from '@/stores/campaign/requireUnitsAsSent';
import { settleQueuedBattles } from '@/stores/campaign/settleQueuedBattles';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { isGeneratedBoard } from '@/utils/gameplay/battlefield/origin';
import { sizeOfMap } from '@/utils/gameplay/boardShape';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { assertUsableBoard } from '@/utils/gameplay/importedBoard';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import { untilLaunchesStored } from './launchesBeingStored';
import { linkedCampaignRoster } from './linkedCampaignRoster';

export type EncounterBattleConfig = Pick<
  IGameConfig,
  | 'mapRadius'
  | 'turnLimit'
  | 'victoryConditions'
  | 'optionalRules'
  | 'environmentalConditions'
>;

interface IEncounterBattleInput {
  readonly playerForce: IForce;
  readonly opponentForce: IForce;
  readonly pilots: readonly IPilot[];
  readonly resolved: IResolvedLaunchCampaign;
  /** The encounter being fought; its contract battle may bring allies. */
  readonly encounterId?: string | null;
  readonly reviewedRules: (campaignId: string) => RecordedHouseRules;
  readonly gameConfig?: EncounterBattleConfig;
  readonly mapConfig?: IMapConfiguration;
  /** The player gives the orders. Only such a battle hides anything. */
  readonly fights?: boolean;
  /**
   * Nothing is launched or forecast, so finished battles of the campaign that
   * wait to be settled are left waiting.
   */
  readonly onlyLooks?: boolean;
}

interface IPreparedEncounterBattle {
  readonly roster: Awaited<ReturnType<typeof linkedCampaignRoster>>;
  readonly prepared: Awaited<ReturnType<typeof buildPreparedBattleData>>;
  readonly engineConfig: Partial<EncounterBattleConfig> & {
    readonly mapRadius: number;
    readonly houseRules?: RecordedHouseRules;
    readonly minefieldSetting?: IMapConfiguration['minefields'];
    readonly hidden?: ReturnType<typeof soloHiddenOpening>;
    readonly preferOpenStarts: boolean;
    readonly grid: ReturnType<typeof createEncounterGrid>;
  };
}

export async function prepareEncounterBattle({
  playerForce,
  opponentForce,
  pilots,
  resolved,
  encounterId,
  reviewedRules,
  gameConfig,
  mapConfig,
  fights = false,
  onlyLooks = false,
}: IEncounterBattleInput): Promise<IPreparedEncounterBattle> {
  assertUsableBoard(mapConfig ?? {});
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
  const requireCampaign = campaignId
    ? guardBattleCampaign(campaignId)
    : undefined;
  const roster = await linkedCampaignRoster(resolved, playerForce);
  if (roster && campaignId && !onlyLooks) {
    requireCampaign?.();
    try {
      // Opening the campaign brings these too, but nobody waits for that. One
      // that cannot be brought now stays kept, and no battle starts without it.
      await untilLaunchesStored(campaignId);
      await deliverBeforeBattle(campaignId, playerForce.assignments);
    } finally {
      // That the campaign was left says more than what failed because of it.
      requireCampaign?.();
    }
    await settleQueuedBattles();
    requireCampaign?.();
  }
  // The campaign's people and units, when this battle is one of its own.
  const own = roster ? useCampaignRosterStore.getState() : undefined;
  const shared = roster ? getCampaignStore().getState().campaign : null;
  const prepared = await buildPreparedBattleData({
    playerForce,
    opponentForce,
    // A unit fights with its crew's skills, in its own trade.
    pilots: own
      ? withCrewSkills(
          pilots,
          own.units,
          shared?.unitMaxStates,
          own.pilots,
          shared?.options ?? {},
        )
      : pilots,
    campaignRoster: roster,
    readCampaignDesign: campaignId
      ? (unit) => fetchAssignedDesign(campaignId, unit)
      : undefined,
    optionalRules: gameConfig?.optionalRules,
    allies:
      shared && encounterId ? encounterAllies(shared, encounterId) : undefined,
    arrivals: mapConfig?.arrivals,
    onGround: mapConfig?.onGround,
    aboard: mapConfig?.aboard,
  });
  if (!prepared.playerAdapted.length || !prepared.opponentAdapted.length)
    throw new Error('Failed to load unit data for one or both forces');

  // A replacement campaign can carry the same unit and pilot IDs.
  if (roster) requireCampaign?.();
  // The forecast starts from the same damage as the battle.
  const campaign = getCampaignStore().getState().campaign;
  const gameUnits = roster
    ? withCampaignConditions(
        prepared,
        campaign?.unitCombatStates,
        useCampaignRosterStore.getState().pilots,
        campaign ? { campaign, crew: pilots } : undefined,
        useCampaignRosterStore.getState().units,
      )
    : prepared.gameUnits;
  // The saved force may be days old. Recheck the pilot and unit after the
  // last asynchronous read, just before starting the simulation.
  if (roster)
    requireUnitsAsSent(
      playerForce.assignments.flatMap(({ rosterUnitId, pilotId }) => {
        const unit = roster.find(({ unitId }) => unitId === rosterUnitId);
        return unit ? [{ ...unit, pilotId: pilotId ?? undefined }] : [];
      }),
      campaign,
      'start',
    );

  const mapRadius = gameConfig?.mapRadius ?? mapConfig?.radius ?? 7;
  const hidden = fights
    ? soloHiddenOpening(mapConfig?.hiddenInformation, mapRadius)
    : undefined;
  return {
    roster,
    prepared: { ...prepared, gameUnits },
    engineConfig: {
      ...(houseRules ? { houseRules } : {}),
      ...(mapConfig?.minefields
        ? { minefieldSetting: mapConfig.minefields }
        : {}),
      ...(hidden && { hidden }),
      preferOpenStarts: isGeneratedBoard(mapConfig ?? {}),
      mapRadius,
      turnLimit: gameConfig?.turnLimit,
      victoryConditions:
        gameConfig?.victoryConditions &&
        Object.freeze([...gameConfig.victoryConditions]),
      optionalRules:
        gameConfig?.optionalRules &&
        Object.freeze([...gameConfig.optionalRules]),
      environmentalConditions: gameConfig?.environmentalConditions,
      grid: createEncounterGrid({
        ...sizeOfMap({ radius: mapRadius, board: mapConfig?.board }),
        terrain: mapConfig?.terrain,
        mapNumber: mapConfig?.mapNumber,
        board: mapConfig?.board,
        mission: recordedMission(gameConfig?.victoryConditions),
        deployRow: hidden?.deployRow,
      }),
    },
  };
}
