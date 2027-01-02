import { createHash } from 'node:crypto';

import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type { ICoopMissionBattle } from '@/lib/campaign/coop/coopMissionMatchId';
import type { CoopPinnedCustomVersions } from '@/lib/multiplayer/server/coopMissionCustomRevision';
import type {
  IMatchCoopMission,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { CampaignType } from '@/types/campaign/CampaignType';
import type { IMission } from '@/types/campaign/Mission';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterEntry,
} from '@/types/campaign/SerializedCampaign';
import type { IGameUnit } from '@/types/gameplay';
import type { IPilotSkills } from '@/types/pilot';

import { resolveCampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import {
  reviewedSharedRules,
  SharedRulesForbidden,
} from '@/lib/campaign/authority/sharedCampaignRules';
import {
  pilotBattleWounds,
  unitCrewFatigue,
  type ICampaignUnitRecord,
} from '@/lib/campaign/battle/battleCondition';
import { storedBombs } from '@/lib/campaign/battle/bombStores';
import { learnSeats } from '@/lib/campaign/battle/learnSeats';
import {
  deployedAirRefusal,
  opponentCanFight,
} from '@/lib/campaign/battle/opponentCanFight';
import { sideRoom } from '@/lib/campaign/battle/soloDeploymentCapacity';
import { unstartedContractRefusal } from '@/lib/campaign/contracts/contractArrival';
import {
  openBattles,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { whyCampaignUnitStaysHome } from '@/lib/campaign/coop/missionForces';
import { COOP_MISSION_UNIT_LIMIT } from '@/lib/campaign/coop/missionPlaces';
import {
  enemyEquipmentOf,
  missionBattleTerms,
  selectBattleOpponents,
} from '@/lib/campaign/encounter/battleOpponents';
import { bringsAirSupport } from '@/lib/campaign/encounter/enemyAirSupport';
import { enemyLancesOf } from '@/lib/campaign/encounter/enemyLances';
import {
  forceStaysOut,
  missionArrivals,
} from '@/lib/campaign/encounter/missionArrivals';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { battleToughness } from '@/lib/campaign/personnel/toughness';
import {
  crewAtLaunch,
  launchCrewSkills,
} from '@/lib/campaign/personnel/vehicleCrew';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import {
  selectUnitReadiness,
  projectReadinessAuthority,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { needsGameMaster } from '@/lib/multiplayer/hostedResult';
import { pinCoopCustomRevisions } from '@/lib/multiplayer/server/coopMissionCustomRevision';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  activeCampaignSessionMembership,
  listActiveCampaignSessionParticipants,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { hasSoloBinding } from '@/services/campaignPersistence/SoloCampaignStore';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { contractBattleIds, isContract } from '@/types/campaign/Mission';
import { EncounterStatus } from '@/types/encounter';
import { sizeOfMap } from '@/utils/gameplay/boardShape';
import { convoyTrucksIn } from '@/utils/gameplay/convoy/convoy';
import { battlePatchError } from '@/utils/gameplay/houseRules';
import {
  projectAssignedPilotAbilities,
  projectSkirmishPilotAbilities,
  type PilotAbilityProjection,
} from '@/utils/gameplay/pilotAbilityProjection';
import { logger } from '@/utils/logger';

import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';
import type { CoopBoundDesigns } from './coopMissionAssignedDesign';

import {
  assignedCatalogUnitsFor,
  readCoopAssignedDesigns,
} from './coopMissionAssignedDesign';
import { coopReinforcementTerms } from './coopReinforcements';

/** What the campaign's saved record says about one deploying unit. */
export type CoopUnitRecord = ICampaignUnitRecord & {
  /** Credits the battle's wounds, kills and experience to its pilot. */
  readonly pilotId?: string;
  /** The campaign's commander, who leads the side (`withForceLeaders`). */
  readonly isCommander?: boolean;
  /** Absent for a unit without a known pilot, who fights as Regular. */
  readonly skills?: IPilotSkills;
  readonly pilotAbilities?: PilotAbilityProjection;
  /** Only in a campaign with fatigue on (`battleCrewFatigue`). */
  readonly fatiguePoints?: number;
  /** The crew besides the driver (`crewAtLaunch`). */
  readonly crewIds?: readonly string[];
  /** Only for a 'Mech with somebody named besides its pilot. */
  readonly crewSkills?: IGameUnit['crewSkills'];
  /** Only for a score other than 0 (`battleToughness`). */
  readonly pilotToughness?: number;
};
/** Keyed by roster unit id. */
export type CoopUnitRecords = ReadonlyMap<string, CoopUnitRecord>;

export class CoopMissionRefusal extends Error {
  constructor(
    readonly status: 400 | 403 | 409,
    readonly code: string,
    message: string = code,
  ) {
    super(message);
    this.name = 'CoopMissionRefusal';
  }
}

export function requireCoopMissionMember(
  mission: Pick<IMatchCoopMission, 'campaignId' | 'sessionId'>,
  playerId: string,
): void {
  if (
    !activeCampaignSessionMembership(
      mission.campaignId,
      mission.sessionId,
      playerId,
    )
  ) {
    throw new CoopMissionRefusal(403, 'COOP_MISSION_FORBIDDEN');
  }
}

/** The refusal the player reads word for word, so it names the unit. */
function designRefusal(
  units: readonly IRosterUnitProjection[],
  unitId: string,
  why: string,
): CoopMissionRefusal {
  const name = units.find((unit) => unit.unitId === unitId)?.unitName;
  return new CoopMissionRefusal(
    409,
    'COOP_MISSION_DESIGN_UNAVAILABLE',
    `${name || 'A unit'} cannot deploy: ${why} Deploy another unit.`,
  );
}

/** The refusal for a deployed unit whose design or revision cannot be used. */
function unitRefusal(
  units: readonly IRosterUnitProjection[],
  {
    reason,
    unitId,
    message,
  }: {
    readonly reason: string;
    readonly unitId: string;
    readonly message: string;
  },
): CoopMissionRefusal {
  if (reason === 'unit-ref')
    return new CoopMissionRefusal(
      400,
      'COOP_MISSION_INVALID_UNIT_REF',
      message,
    );
  logger.warn(`[coop-mission] ${message}`);
  return designRefusal(
    units,
    unitId,
    'its design no longer exists or cannot be read.',
  );
}

/** The pilot's own record, or a recruit's offer when there is none yet. */
function pilotSkills({
  pilotId,
  statblockData,
}: SerializedCampaignRosterEntry): IPilotSkills | undefined {
  const skills = getPilotRepository().getById(pilotId)?.skills ?? statblockData;
  return skills && { gunnery: skills.gunnery, piloting: skills.piloting };
}

/**
 * From the pilot's own record, or a recruit's offer when there is none yet.
 * These replace the hosted unit's, so they take the match's rules too.
 */
function pilotAbilities(
  { pilotId, statblockData }: SerializedCampaignRosterEntry,
  optionalRules: readonly string[] | undefined,
): PilotAbilityProjection {
  const record = getPilotRepository().getById(pilotId);
  return record
    ? projectAssignedPilotAbilities(record, optionalRules)
    : projectSkirmishPilotAbilities(
        { abilities: statblockData?.abilityIds },
        optionalRules,
      );
}

/** How many battles the saved contract counts, and which were lost again. */
export function coopBattlesFought(mission: {
  readonly campaignId: string;
  readonly missionId: string;
}): Required<Pick<ICoopMissionBattle, 'battlesFought' | 'lostBattles'>> {
  const stored = readCampaign(mission.campaignId);
  if (stored.kind !== 'ok') return { battlesFought: 0, lostBattles: [] };
  const { body } = stored.record;
  const entry = body.missions.find(([id]) => id === mission.missionId);
  return {
    battlesFought: contractBattleIds(entry?.[1]).length,
    lostBattles: lostBattleIds(body),
  };
}

/**
 * Refuses a contract battle that a result has decided, whether the campaign
 * counts that result or still keeps it waiting, and one that was begun in
 * single-player and is not closed on the campaign: both games would count. One
 * let pass is not refused.
 */
function refuseDecidedBattle(
  body: SerializedCampaignBody,
  mission: IMission | undefined,
  scenarioId: string | null | undefined,
): void {
  const battle =
    mission && isContract(mission)
      ? mission.battles?.find(({ id }) => id === scenarioId)
      : undefined;
  if (!battle) return;
  if (
    battle.matchId !== undefined ||
    waitingResult(battle, body.pendingBattleOutcomes ?? [])
  )
    throw new CoopMissionRefusal(409, 'COOP_MISSION_BATTLE_DECIDED');
  const begun = battle.encounterId
    ? getEncounterRepository().getEncounterById(battle.encounterId)
    : null;
  if (
    begun?.gameSessionId &&
    (begun.status === EncounterStatus.Launched ||
      begun.status === EncounterStatus.Completed) &&
    !isCoopMissionMatchId(begun.gameSessionId) &&
    !isBattleOutcomeApplied(body, begun.gameSessionId)
  )
    throw new CoopMissionRefusal(409, 'COOP_MISSION_BATTLE_BEGUN_ALONE');
}

export function admitCoopMission(
  body: CreateCoopMissionMatchBody,
  entry: ICampaignHostRegistryEntry,
  actorId: string,
  /** How fast the units from elsewhere travel (`coopArrivalSpeeds`). */
  speeds: ReadonlyMap<string, number> = new Map(),
): {
  readonly unitBootstrap: readonly IMatchUnitBootstrapEntry[];
  readonly playerIds: readonly string[];
  readonly pinnedCustomVersions: CoopPinnedCustomVersions;
  readonly assignedDesigns: CoopBoundDesigns;
  readonly houseRules: ReturnType<typeof reviewedSharedRules>;
  readonly assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
  readonly unitRecords: CoopUnitRecords;
} {
  const mission = body.coopCampaign;
  requireCoopMissionMember(mission, actorId);
  const { battlesFought } = coopBattlesFought(mission);
  const campaign = readCampaign(mission.campaignId);
  const stored =
    campaign.kind === 'ok'
      ? campaign.record.body.missions.find(
          ([id]) => id === mission.missionId,
        )?.[1]
      : undefined;
  // Before the head: the result that decided the battle has moved it too.
  if (campaign.kind === 'ok')
    refuseDecidedBattle(campaign.record.body, stored, body.config?.scenarioId);
  const current = resolveCampaignLaunchHead(
    campaignLaunchHeadPorts(),
    mission.campaignId,
  );
  const expected = mission.expectedHead;
  if (
    entry.host.isClosed() ||
    current.kind !== 'head' ||
    current.branchId !== expected.branchId ||
    current.revision !== expected.revision ||
    current.effectiveGeneration !== expected.effectiveGeneration
  ) {
    throw new CoopMissionRefusal(409, 'COOP_MISSION_STALE_HEAD');
  }
  if (campaign.kind !== 'ok' || !stored) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_UNKNOWN');
  }
  const unstarted = unstartedContractRefusal(
    stored,
    new Date(campaign.record.body.currentDate),
  );
  if (unstarted)
    throw new CoopMissionRefusal(
      409,
      'COOP_MISSION_CONTRACT_NOT_STARTED',
      unstarted,
    );
  if (
    battlePatchError(body.config) ||
    hasSoloBinding(getSQLiteService().getDatabase(), mission.campaignId)
  ) {
    throw new CoopMissionRefusal(409, 'COOP_MISSION_HOUSE_RULES_UNSUPPORTED');
  }
  let houseRules;
  try {
    houseRules = reviewedSharedRules(entry, actorId);
  } catch (error) {
    if (error instanceof SharedRulesForbidden)
      throw new CoopMissionRefusal(403, 'COOP_MISSION_FORBIDDEN');
    throw new CoopMissionRefusal(409, 'COOP_MISSION_RULES_REVIEW_REQUIRED');
  }
  // A pick of a unit that stays home no longer counts below, so the launch
  // says why here instead of asking for the pick again.
  for (const unitId of mission.contributions
    .filter((contribution) => contribution.choice === 'deploy')
    .flatMap((contribution) => contribution.unitIds)) {
    const why = whyCampaignUnitStaysHome(campaign.record.body, unitId);
    if (why)
      throw new CoopMissionRefusal(409, 'COOP_MISSION_UNIT_NOT_READY', why);
  }
  const records = entry.getParticipationRecords(mission.missionId);
  const members = listActiveCampaignSessionParticipants(
    mission.campaignId,
    mission.sessionId,
  );
  const contributions = mission.contributions;
  if (
    records.filter((record) => record.force).length !== contributions.length ||
    members.some(
      (member) =>
        member.seat === 'player' &&
        !records.some((record) => record.playerId === member.participantId),
    )
  ) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_PARTICIPATION_REQUIRED');
  }
  const battle = openBattles(stored).find(
    ({ id }) => id === body.config?.scenarioId,
  );
  const terms = coopReinforcementTerms(
    campaign.record.body,
    mission.missionId,
    battle,
    mission.forcesArriveLater === true,
  );
  const state = entry.host.getState();
  const owners = new Map<string, string>();
  const players = new Set<string>();
  for (const contribution of contributions) {
    const record = records.find(
      (row) => row.force?.id === contribution.forceId,
    );
    const force = record?.force;
    const roster = state.forceUnits?.[contribution.forceId];
    if (
      !record ||
      !force ||
      !roster ||
      // A force that cannot come leaves its player in Command HQ.
      (record.choice !== contribution.choice &&
        !(
          contribution.choice === 'command-hq' &&
          forceStaysOut(terms, contribution.unitIds)
        )) ||
      players.has(record.playerId) ||
      !members.some((member) => member.participantId === record.playerId) ||
      contribution.unitIds.length !== force.unitIds.length ||
      contribution.unitIds.some(
        (id) => !roster.includes(id) || !force.unitIds.includes(id),
      ) ||
      new Set(contribution.unitIds).size !== contribution.unitIds.length
    ) {
      throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_CONTRIBUTION');
    }
    players.add(record.playerId);
    if (contribution.choice === 'deploy') {
      for (const unitId of contribution.unitIds) {
        if (owners.has(unitId))
          throw new CoopMissionRefusal(400, 'COOP_MISSION_DUPLICATE_UNIT');
        owners.set(unitId, record.playerId);
      }
    }
  }
  if (
    owners.size === 0 ||
    new Set(body.unitBootstrap.map((unit) => unit.unitId)).size !==
      body.unitBootstrap.length
  ) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_UNITS');
  }
  // The admitted force owners, not the campaign role, tell us whether
  // the host will play. The computer is always the opposing side here.
  if (
    needsGameMaster(
      body.config,
      [...owners.values()].includes(entry.hostPlayerId),
      false,
    )
  )
    throw new CoopMissionRefusal(
      409,
      'COOP_MISSION_NEEDS_GAME_MASTER',
      'A custom objective needs a game master. Stay in Command HQ or turn off hidden information.',
    );
  const marker = readCampaignMigrationMarker(mission.campaignId);
  const mode = resolveCampaignAuthorityMode({
    marker: marker.kind === 'ok' ? marker.marker : null,
    markerUnreadable: marker.kind === 'corrupt',
    journalHasStream: current.kind === 'head',
  });
  const authority = projectReadinessAuthority(
    mode,
    mode.kind === 'journal'
      ? readCampaignJournalState(
          getSQLiteService().getDatabase(),
          mission.campaignId,
        ).rosterUnits
      : undefined,
  );
  const storedRoster = campaign.record.body.rosterProjection;
  /** Why the unit cannot fight in this battle, or undefined when it can. */
  const whyNot = (unit: IRosterUnitProjection): string | undefined => {
    const blocker = selectUnitReadiness({
      unit,
      campaign: campaign.record.body,
      pilots: storedRoster?.pilots,
      authority,
    }).reasons.find((reason) => reason.severity === 'blocker');
    if (blocker) return blocker.message;
    const barred =
      unit.unitRef &&
      deployedAirRefusal(unit.unitRef, body.config?.environmentalConditions);
    if (barred) return `${unit.unitName} ${barred}.`;
    const refused = terms?.refusalOf(unit.unitId);
    return refused && `${unit.unitName}: ${refused}`;
  };
  const unitRecords = new Map<string, CoopUnitRecord>();
  for (const unitId of owners.keys()) {
    const unit = storedRoster?.units.find((entry) => entry.unitId === unitId);
    if (!unit)
      throw new CoopMissionRefusal(
        409,
        'COOP_MISSION_UNIT_NOT_READY',
        'Deploying unit is missing from the campaign roster.',
      );
    const why = whyNot(unit);
    if (why)
      throw new CoopMissionRefusal(409, 'COOP_MISSION_UNIT_NOT_READY', why);
    const pilot = storedRoster?.pilots.find(
      (entry) => entry.pilotId === unit.pilotId,
    );
    const people = (storedRoster?.pilots ?? []).map(deserializeRosterEntry);
    const crewFatigue = unitCrewFatigue(
      {
        campaign: {
          ...campaign.record.body,
          campaignType: campaign.record.body.campaignType as CampaignType,
        },
        crew: people.flatMap(
          ({ pilotId }) => getPilotRepository().getById(pilotId) ?? [],
        ),
      },
      unit,
      pilot && deserializeRosterEntry(pilot),
      people,
      undefined,
    );
    // A unit fights with its crew's skills, in its own trade.
    const { unitMaxStates } = campaign.record.body;
    learnSeats(mission.campaignId, [unit], unitMaxStates);
    const limits = unitMaxStates?.[unitId];
    const crewSkills = launchCrewSkills(
      unit,
      limits,
      people,
      (member) =>
        getPilotRepository().getById(member.pilotId)?.skills ??
        member.statblockData,
      campaign.record.body.options,
    );
    const crewIds = crewAtLaunch(unit, limits, people);
    unitRecords.set(unitId, {
      ...(crewFatigue && { fatiguePoints: crewFatigue.points }),
      ...(crewIds && { crewIds }),
      ...(crewSkills?.crewSkills && { crewSkills: crewSkills.crewSkills }),
      ...battleToughness(campaign.record.body, pilot?.pilotId),
      name: unit.unitName,
      state: campaign.record.body.unitCombatStates[unitId],
      pilotWounds: pilotBattleWounds(pilot && deserializeRosterEntry(pilot)),
      bombs: storedBombs(campaign.record.body),
      pilotId: pilot?.pilotId,
      isCommander: pilot?.isCommander,
      skills: crewSkills
        ? { gunnery: crewSkills.gunnery, piloting: crewSkills.piloting }
        : pilot && pilotSkills(pilot),
      pilotAbilities:
        pilot && pilotAbilities(pilot, body.config?.optionalRules),
    });
  }
  const arrivals = missionArrivals(terms, [...owners.keys()], speeds);
  const playerUnits = body.unitBootstrap
    .filter((unit) => unit.side === 'player')
    .map((unit): IMatchUnitBootstrapEntry => {
      const ownerPlayerId = owners.get(unit.unitId);
      if (
        !ownerPlayerId ||
        state.rosterUnits[unit.unitId]?.unitRef !== unit.unitRef
      ) {
        throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_UNIT_REF');
      }
      const late = arrivals.get(unit.unitId);
      return {
        ...unit,
        ownerPlayerId,
        ...(late && { arrivesOnTurn: late.turn }),
      };
    });
  if (playerUnits.length !== owners.size) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_INCOMPLETE_ROSTER');
  }
  const storedUnits = storedRoster?.units ?? [];
  const assigned = readCoopAssignedDesigns(
    mission.campaignId,
    playerUnits,
    storedUnits,
  );
  if (assigned.kind === 'refused') {
    throw unitRefusal(storedUnits, assigned);
  }
  // Only an explicitly unbound unit keeps the legacy library revision read.
  const pins = pinCoopCustomRevisions(
    playerUnits.filter((unit) => !assigned.bound.has(unit.unitId)),
    storedUnits,
  );
  if (pins.kind === 'refused') {
    throw unitRefusal(storedUnits, pins);
  }
  const worth = (
    units: readonly {
      readonly unitId: string;
      readonly unitRef: string;
      readonly sourceVersion?: number;
    }[],
  ) => ({
    playerUnits: units.length,
    playerBV: units.reduce((sum, { unitId, unitRef, sourceVersion }) => {
      try {
        const value = fieldedBattleValue(mission.campaignId, [
          {
            rosterUnitId: unitId,
            unitRef,
            libraryVersion: pins.versions.get(unitId) ?? sourceVersion,
          },
        ]);
        return sum + value;
      } catch (error) {
        logger.warn(`[coop-mission] no Battle Value for ${unitRef}`, error);
        throw designRefusal(
          storedUnits,
          unitId,
          'its Battle Value cannot be worked out.',
        );
      }
    }, 0),
  });
  // The enemy is sized to the deployed units. When some arrive later it is sized
  // as in a solo campaign (`forceToAnswer`): to those on the map, or to the
  // battle's own lance where that is worth more.
  const starting = worth(
    playerUnits.filter(({ arrivesOnTurn }) => !arrivesOnTurn),
  );
  const lance = new Set(
    terms &&
      campaign.record.body.forces.find(([id]) => id === battle?.forceId)?.[1]
        .unitIds,
  );
  const ownLance = worth(
    storedUnits.flatMap((unit) =>
      unit.unitRef && lance.has(unit.unitId) && !whyNot(unit)
        ? [{ ...unit, unitRef: unit.unitRef }]
        : [],
    ),
  );
  const drawnFrom = battle
    ? mission.campaignId
    : [
        mission.campaignId,
        mission.missionId,
        ...(battlesFought > 0 ? [battlesFought] : []),
      ].join(':');
  const { rngSeed } = campaign.record.body;
  if (body.config?.fogOfWar && rngSeed === undefined)
    throw new CoopMissionRefusal(409, 'COOP_MISSION_FOG_WITHOUT_SEED');
  const trucks = convoyTrucksIn(battle);
  const enemies = selectBattleOpponents({
    // A contract battle names itself; any other mission is drawn like one.
    battle:
      battle ??
      missionBattleTerms(
        mission.missionId,
        stored,
        campaign.record.body.currentDate,
      ),
    equipment: enemyEquipmentOf(stored),
    lances: enemyLancesOf(
      campaign.record.body.options,
      body.config?.environmentalConditions,
    ),
    airSupport: bringsAirSupport(battle, campaign.record.body.options),
    ...(ownLance.playerBV > starting.playerBV ? ownLance : starting),
    // The trucks take their places first.
    unitLimit: Math.max(
      1,
      sideRoom(
        sizeOfMap({ radius: body.config.mapRadius, board: body.config.board }),
        COOP_MISSION_UNIT_LIMIT,
      ) - trucks.length,
    ),
    canFight: opponentCanFight(body.config?.environmentalConditions),
    // Whoever has the campaign can repeat an open mission's draw. A hidden one
    // also takes the seed of the campaign's dice, which no guest is sent.
    seed: body.config?.fogOfWar
      ? `${drawnFrom}:${resolveCampaignSeed({ id: mission.campaignId, rngSeed })}`
      : drawnFrom,
  });
  const opponentId = (index: number): string =>
    `coop-opponent:${createHash('sha256')
      .update(JSON.stringify([mission.campaignId, mission.missionId, index]))
      .digest('hex')}`;
  const opponents = [
    ...enemies,
    ...trucks.map(({ unitRef }) => ({ unitRef, ridesIn: undefined })),
  ].map(
    ({ unitRef, ridesIn }, index): IMatchUnitBootstrapEntry => ({
      unitId: opponentId(index),
      unitRef,
      side: 'opponent',
      ...(ridesIn !== undefined && { startAboard: opponentId(ridesIn) }),
    }),
  );
  // The employer's units come from the saved battle, never from the request.
  const allies = (battle?.allies ?? []).map(
    ({ unitRef }, index): IMatchUnitBootstrapEntry => ({
      unitId: `coop-ally:${createHash('sha256')
        .update(JSON.stringify([mission.campaignId, battle?.id, index]))
        .digest('hex')}`,
      unitRef,
      side: 'player',
      playedBy: 'computer',
    }),
  );
  const unitBootstrap = [...playerUnits, ...allies, ...opponents];
  if (unitBootstrap.length > COOP_MISSION_UNIT_LIMIT) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_ROSTER_LIMIT');
  }
  if (
    [...allies, ...opponents].some((unit) => state.rosterUnits[unit.unitId]) ||
    new Set(unitBootstrap.map((unit) => unit.unitId)).size !==
      unitBootstrap.length
  ) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_OPFOR');
  }
  assertCoopOpponentRows(body, opponents);
  return {
    unitBootstrap,
    houseRules,
    playerIds: Array.from(players),
    pinnedCustomVersions: pins.versions,
    assignedDesigns: assigned.bound,
    assignedCatalogUnits: assignedCatalogUnitsFor(assigned.bound, storedUnits),
    unitRecords,
  };
}

/**
 * What the request named. Fixed field order makes persisted rows independent of
 * object key order. The arrival turn is the server's own and not part of it.
 */
export function coopUnitIdentity(unit: IMatchUnitBootstrapEntry): string {
  return JSON.stringify([
    unit.unitId,
    unit.unitRef,
    unit.side,
    unit.ownerPlayerId,
    unit.name,
    unit.pilotRef,
    unit.gunnery,
    unit.piloting,
    unit.startHex ? [unit.startHex.q, unit.startHex.r] : null,
    // Left out for the others, so a mission from before keeps its fingerprint.
    ...(unit.playedBy ? [unit.playedBy] : []),
  ]);
}

function assertCoopOpponentRows(
  body: CreateCoopMissionMatchBody,
  opponents: readonly IMatchUnitBootstrapEntry[],
): void {
  const supplied = body.unitBootstrap.filter(
    (unit) => unit.side === 'opponent',
  );
  if (supplied.length === 0) return;
  const expected = new Map(
    opponents.map((unit) => [unit.unitId, coopUnitIdentity(unit)]),
  );
  if (
    supplied.length !== opponents.length ||
    new Set(supplied.map((unit) => unit.unitId)).size !== supplied.length ||
    supplied.some(
      (unit) => expected.get(unit.unitId) !== coopUnitIdentity(unit),
    )
  ) {
    throw new CoopMissionRefusal(400, 'COOP_MISSION_INVALID_OPFOR');
  }
}

/** Retry authority is the immutable bootstrap, never a newly advanced head. */
export function validatePersistedCoopRoster(
  body: CreateCoopMissionMatchBody,
  roster: readonly IMatchUnitBootstrapEntry[],
): void {
  const players = roster.filter(
    (unit) => unit.side === 'player' && !unit.playedBy,
  );
  const supplied = body.unitBootstrap.filter((unit) => unit.side === 'player');
  if (
    supplied.length !== players.length ||
    new Set(body.unitBootstrap.map((unit) => unit.unitId)).size !==
      body.unitBootstrap.length ||
    supplied.some((unit) => {
      const stored = players.find((row) => row.unitId === unit.unitId);
      return (
        !stored?.ownerPlayerId ||
        coopUnitIdentity({ ...unit, ownerPlayerId: stored.ownerPlayerId }) !==
          coopUnitIdentity(stored)
      );
    })
  ) {
    throw new CoopMissionRefusal(409, 'COOP_MISSION_IDENTITY_CONFLICT');
  }
  assertCoopOpponentRows(
    body,
    roster.filter((unit) => unit.side === 'opponent'),
  );
}
