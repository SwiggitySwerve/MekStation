/**
 * Build the persisted encounter for one solo campaign scenario: a bound
 * encounter, the selected campaign units with their roster pilots, and an AI
 * opponent with its own pilots. The caller holds the write
 * transaction, so a refusal here or in its final preview leaves no rows.
 */
import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { DEFAULT_PILOT_SKILLS } from '@/constants/PilotConstants';
import { battleConditions } from '@/constants/scenario/battleConditions';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  readSoloAuthority,
  soloDatabase,
  type ISoloAuthority,
} from '@/lib/campaign/authority/soloAuthority';
import {
  SoloDeploymentCapacityError,
  SOLO_DEPLOYMENT_MAX_UNITS,
  sideRoom,
  soloFormationFor,
} from '@/lib/campaign/battle/soloDeploymentCapacity';
import {
  enemyEquipmentOf,
  missionBattleTerms,
  selectBattleOpponents,
} from '@/lib/campaign/encounter/battleOpponents';
import { bringsAirSupport } from '@/lib/campaign/encounter/enemyAirSupport';
import { enemyLancesOf } from '@/lib/campaign/encounter/enemyLances';
import {
  opponentCount,
  type AssignedForceUnit,
} from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.forceUnits';
import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import {
  soloBattleSettingsSchema,
  type SoloEncounterSelection,
} from '@/types/campaign/SoloEncounter';
import {
  VictoryConditionType,
  type IImportedBoard,
  type TerrainPreset,
} from '@/types/encounter';
import { ForcePosition } from '@/types/force';
import { PilotType } from '@/types/pilot';
import { UnsupportedBattleUnitError } from '@/types/unit/CombatUnitFamily';
import { ENEMY_AIR_SUPPORT } from '@/utils/gameplay/aerospace/airSupportId';
import { sizeOfMap } from '@/utils/gameplay/boardShape';
import { type IMinefieldSetting } from '@/utils/gameplay/minefields/minefieldSetting';

import { deployedAirRefusal, opponentCanFight } from './opponentCanFight';
import { createSoloScenarioEncounter } from './soloScenario';

export interface ISoloDeploymentRequest {
  readonly missionId: string;
  readonly scenarioId: string;
  readonly forceId: string;
  readonly rosterUnitIds: readonly string[];
  readonly terrain: TerrainPreset;
  readonly radius: number;
  readonly turnLimit: number;
  readonly opponentRef?: string;
  readonly minefields?: IMinefieldSetting;
  readonly mission?: EncounterMission;
  readonly customObjective?: string;
  readonly conditions?: IEnvironmentalConditions;
  /** A finished map the battle is fought on; it decides the radius. */
  readonly board?: IImportedBoard;
  readonly origin?: IBattlefieldOrigin;
}

function created(result: { success: boolean; id?: string; error?: string }) {
  if (!result.success || !result.id)
    throw new Error(result.error ?? 'Solo deployment write failed');
  return result.id;
}

/** Each selected unit is a distinct member of the chosen campaign force with
 * its roster design and pilot. The caller's final preview owns readiness,
 * construction, pilot records and roster-pilot agreement. */
function selectedUnits(
  { record, journalState }: ISoloAuthority,
  forceId: string,
  rosterUnitIds: readonly string[],
  conditions: ISoloDeploymentRequest['conditions'],
): AssignedForceUnit[] {
  const roster = record.body.rosterProjection;
  if (!roster || roster.campaignId !== record.campaignId)
    throw new Error('Missing campaign roster');
  const members = (
    journalState ?? authoritativeStateFromSerializedCampaign(record)
  ).forceUnits?.[forceId];
  if (!members) throw new Error('Unknown campaign force');
  if (
    !rosterUnitIds.length ||
    new Set(rosterUnitIds).size !== rosterUnitIds.length
  )
    throw new Error('Select each campaign unit once');
  return rosterUnitIds.map((rosterUnitId) => {
    const units = roster.units.filter((unit) => unit.unitId === rosterUnitId);
    const [unit, ...others] = units;
    if (!members.includes(rosterUnitId) || !unit || others.length > 0)
      throw new Error('A selected unit is not in this campaign force');
    if (!unit.unitRef) throw new Error('A selected unit has no design');
    const barred = deployedAirRefusal(unit.unitRef, conditions);
    // Its sentence reaches the player (soloCampaignRoute.ts).
    if (barred)
      throw new UnsupportedBattleUnitError(`${unit.unitName} ${barred}.`);
    // The roster reference keeps any pinned custom identity unchanged.
    return { unitRef: unit.unitRef, pilotRef: unit.pilotId, rosterUnitId };
  });
}

/** The design the player chose, else the mission's enemy of the day. */
function opponentUnits(
  { record }: ISoloAuthority,
  missionId: string,
  player: readonly AssignedForceUnit[],
  opponentRef: string | undefined,
  map: Pick<ISoloDeploymentRequest, 'radius' | 'board' | 'conditions'>,
  airSupport: boolean,
): readonly AssignedForceUnit[] {
  if (opponentRef !== undefined) {
    if (!representativeUnitByRef(opponentRef))
      throw new Error('Unsupported opponent design');
    return Array.from({ length: opponentCount(player) }, () => ({
      unitRef: opponentRef,
    }));
  }
  const { campaignId, body } = record;
  const mission = body.missions.find(([id]) => id === missionId)?.[1];
  return selectBattleOpponents({
    battle: missionBattleTerms(missionId, mission, body.currentDate),
    equipment: enemyEquipmentOf(mission),
    lances: enemyLancesOf(body.options, map.conditions),
    airSupport,
    playerBV: fieldedBattleValue(campaignId, player),
    playerUnits: player.length,
    unitLimit: sideRoom(sizeOfMap(map), SOLO_DEPLOYMENT_MAX_UNITS),
    seed: `${campaignId}:${missionId}`,
    canFight: opponentCanFight(map.conditions),
  }).map(({ bv: _bv, ...unit }) => unit);
}

/** `leaderRef` is the pilot who leads the force; without one of them in it,
 * the first unit leads. */
function persistForce(
  name: string,
  units: readonly AssignedForceUnit[],
  campaignId?: string,
  leaderRef?: string,
): { readonly forceId: string; readonly aboard: Record<string, string> } {
  const forceType = soloFormationFor(units.length);
  if (!forceType) throw new Error('Too many units for one formation');
  const repository = getForceRepository();
  const forceId = created(repository.createForce({ name, forceType }));
  const slots = repository.getForceById(forceId)?.assignments ?? [];
  const leader = Math.max(
    0,
    units.findIndex(({ pilotRef }) => pilotRef && pilotRef === leaderRef),
  );
  const aboard: Record<string, string> = {};
  units.forEach((unit, index) => {
    const slot = slots[index];
    if (!slot) throw new Error('Formation slot is missing');
    const carrier =
      unit.ridesIn === undefined ? undefined : slots[unit.ridesIn];
    if (carrier) aboard[slot.id] = carrier.id;
    created(
      repository.updateAssignment(slot.id, {
        unitId: unit.unitRef,
        pilotId: unit.pilotRef,
        ...(leader > 0 && {
          position:
            index === leader ? ForcePosition.Lead : ForcePosition.Member,
        }),
        ...(unit.rosterUnitId && {
          rosterUnitId: unit.rosterUnitId,
          campaignId,
        }),
      }),
    );
  });
  return { forceId, aboard };
}

/** Fresh persisted pilots, so the AI never claims a campaign pilot. */
function opponentPilots(
  units: readonly AssignedForceUnit[],
): AssignedForceUnit[] {
  return units.map((unit, index) => ({
    ...unit,
    pilotRef: created(
      getPilotRepository().create({
        identity: { name: `Opposing Pilot ${index + 1}` },
        type: PilotType.Persistent,
        skills: DEFAULT_PILOT_SKILLS,
      }),
    ),
  }));
}

/**
 * Must run inside the caller's write transaction. Refusals throw so that
 * transaction rolls back every encounter, force and pilot row written here.
 */
export function materializeSoloDeployment(
  access: ISoloCampaignAccess,
  input: ISoloDeploymentRequest,
): SoloEncounterSelection {
  const db = soloDatabase();
  if (!db.inTransaction)
    throw new Error('Solo deployment requires the caller transaction');
  const { missionId, scenarioId, forceId, rosterUnitIds } = input;
  soloRequestIdSchema.parse(forceId);
  rosterUnitIds.forEach((id) => soloRequestIdSchema.parse(id));
  const settings = soloBattleSettingsSchema.parse({
    mapConfig: {
      radius: input.board?.radius ?? input.radius,
      terrain: input.terrain,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
      minefields: input.minefields,
      conditions: input.conditions && battleConditions(input.conditions),
      board: input.board,
      origin: input.origin,
    },
    victoryConditions: [
      input.mission
        ? { type: VictoryConditionType.Mission, mission: input.mission }
        : input.customObjective
          ? {
              type: VictoryConditionType.Custom,
              description: input.customObjective,
            }
          : { type: VictoryConditionType.DestroyAll },
      { type: VictoryConditionType.TurnLimit, turnLimit: input.turnLimit },
    ],
  });
  const source = readSoloAuthority(db, access);
  const { campaignId } = source.record;
  const player = selectedUnits(
    source,
    forceId,
    rosterUnitIds,
    input.conditions,
  );
  // Refuse a force that does not fit before any row is written.
  SoloDeploymentCapacityError.check(
    player.length,
    sizeOfMap(settings.mapConfig),
  );
  // Fighters help the mission's enemy, never one the player chose.
  const airSupport =
    input.opponentRef === undefined &&
    bringsAirSupport({ id: missionId }, source.record.body.options);
  const opponents = opponentUnits(
    source,
    missionId,
    player,
    input.opponentRef,
    settings.mapConfig,
    airSupport,
  );
  const mission = source.record.body.missions.find(
    ([id]) => id === missionId,
  )?.[1];
  // Binds the encounter after rechecking the owner and the active mission.
  const encounterId = createSoloScenarioEncounter(access, {
    missionId,
    scenarioId,
    name: mission?.name ?? scenarioId,
  });
  const { forceId: playerForceId } = persistForce(
    'Campaign deployment',
    player,
    campaignId,
    source.record.body.rosterProjection?.pilots.find(
      (pilot) => pilot.isCommander,
    )?.pilotId,
  );
  const { forceId: opponentForceId, aboard } = persistForce(
    'Opposing force',
    opponentPilots(opponents),
  );
  created(
    getEncounterService().updateEncounter(encounterId, {
      playerForceId,
      opponentForceId,
      mapConfig: {
        ...settings.mapConfig,
        ...(Object.keys(aboard).length > 0 && { aboard }),
      },
      victoryConditions: settings.victoryConditions,
      ...(airSupport && { optionalRules: [ENEMY_AIR_SUPPORT] }),
    }),
  );
  return {
    missionId,
    scenarioId,
    encounterId,
    forceId,
    rosterUnitIds: [...rosterUnitIds],
  };
}
