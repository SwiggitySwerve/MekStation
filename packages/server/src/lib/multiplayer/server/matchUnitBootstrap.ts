import { randomInt } from 'node:crypto';

import type { ReadCustomCombatDefinition } from '@/engine/InteractiveSession.recovery';
import type { IAdaptedUnit } from '@/engine/types';
import type {
  IMatchCoopMission,
  IMatchMeta,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type {
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { adaptAssignedConstruction } from '@/engine/adapters/adaptAssignedDesign';
import {
  adaptUnit,
  adaptUnitFromData,
} from '@/engine/adapters/CompendiumAdapter';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import { battleCondition } from '@/lib/campaign/battle/battleCondition';
import { buildMatchRoster } from '@/lib/multiplayer/matchRoster';
import {
  buildHostGameUnitFromAdapted,
  parseBootstrapEnvironmentalConditions,
} from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  readServerCustomCombatDefinition,
  readServerCustomCombatDefinitionVersion,
} from '@/services/units/serverCustomCombatDefinition';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import {
  recordedHouseRulesSchema,
  type RecordedHouseRules,
} from '@/types/gameplay/HouseRules';
import {
  readLogReplayFidelityVersion,
  RECORDED_BATTLE_RELEASE,
} from '@/types/gameplay/ReplayFidelityVersion';
import {
  assertFamilyCanBattle,
  assertFamilyInCampaign,
} from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';
import { sizeOfMap } from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import {
  facingMiddle,
  freeForAllPlacements,
} from '@/utils/gameplay/freeForAllPlacement';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { validateBattleFlags } from '@/utils/gameplay/houseRules';
import {
  layMinefields,
  minefieldSettingSchema,
} from '@/utils/gameplay/minefields/minefieldSetting';
import { crippleVictoryToken } from '@/utils/gameplay/objectives/crippleCondition';
import { customVictoryToken } from '@/utils/gameplay/objectives/customCondition';
import { missionVictoryToken } from '@/utils/gameplay/objectives/missionCondition';
import { RETREAT_VICTORY_TOKEN } from '@/utils/gameplay/objectives/retreatCondition';
import { withForceLeaders } from '@/utils/gameplay/pilotAbilityProjection';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';
import { logger } from '@/utils/logger';

import type { CoopUnitRecord, CoopUnitRecords } from './coopMissionAdmission';
import type { BoundAssignedDesign } from './coopMissionAssignedDesign';
import type { IMatchHostBootstrap } from './ServerMatchHostBootstrap';

import { readRecordedCatalogDesigns } from './coopMissionAssignedDesign';
import { hidesInformation } from './fogMatchAdmission';
import { nameMatchUnits } from './matchUnitAdmission';

export const DEFAULT_SERVER_RANDOM_SEED = 0xc0ffee;

/**
 * Resolve the deterministic RNG seed for server session recovery without
 * mutating `session.config.seed`. Explicit override wins when finite;
 * otherwise a persisted finite `config.seed` is used, else legacy `0xc0ffee`.
 */
export function resolveRecoveredRandomSeed(
  configSeed: IGameSession['config']['seed'],
  explicitRandomSeed?: number,
): number {
  if (
    typeof explicitRandomSeed === 'number' &&
    Number.isFinite(explicitRandomSeed)
  ) {
    return explicitRandomSeed;
  }
  if (typeof configSeed === 'number' && Number.isFinite(configSeed)) {
    return configSeed;
  }
  return DEFAULT_SERVER_RANDOM_SEED;
}

/**
 * Default units for a layout's playing seats: what Choose Units
 * offers first, one unit per seat, never per occupant. A spectator-seated GM
 * owns no units; the two 1v1 players still spawn.
 */
export function buildDefaultMatchUnitBootstrap(
  layout: TeamLayout | undefined,
  mapRadius: number,
): readonly IMatchUnitBootstrapEntry[] {
  return nameMatchUnits(buildMatchRoster(layout ?? '1v1', {}, mapRadius));
}

/** Two sides face each other; more than two all face the middle. */
function startFacing(
  { startHex }: IMatchUnitBootstrapEntry,
  side: GameSide,
  freeForAll: boolean,
): Facing {
  if (freeForAll && startHex) return facingMiddle(startHex);
  return side === GameSide.Player ? Facing.North : Facing.South;
}

export class MatchUnitReferenceError extends Error {
  constructor(readonly unitRef: string) {
    super(`Unit bootstrap failed: unknown unitRef ${unitRef}`);
    this.name = 'MatchUnitReferenceError';
  }
}

async function adaptBootstrapUnit(
  entry: IMatchUnitBootstrapEntry,
  pinnedVersion: number | undefined,
  assigned: BoundAssignedDesign | undefined,
  record: CoopUnitRecord | undefined,
  optionalRules: readonly string[],
  fatigue: boolean,
  freeForAll: boolean,
  secret: boolean,
): Promise<{ readonly adapted: IAdaptedUnit; readonly gameUnit: IGameUnit }> {
  const side = entry.side as GameSide;
  const facing = startFacing(entry, side, freeForAll);
  const readCustom: ReadCustomCombatDefinition =
    pinnedVersion === undefined
      ? readServerCustomCombatDefinition
      : (id) => readServerCustomCombatDefinitionVersion(id, pinnedVersion);
  const options = {
    secret,
    side,
    position: entry.startHex,
    facing,
    gunnery: record?.skills?.gunnery ?? entry.gunnery,
    piloting: record?.skills?.piloting ?? entry.piloting,
  };
  const adapted = assigned
    ? adaptAssignedConstruction(entry.unitRef, assigned, options)
    : await adaptUnit(entry.unitRef, options, readCustom);
  if (!adapted) {
    throw new MatchUnitReferenceError(entry.unitRef);
  }
  // A unit with a record belongs to a campaign.
  (record ? assertFamilyInCampaign : assertFamilyCanBattle)(
    entry.name ?? entry.unitRef,
    parseUnitReference(entry.unitRef).family,
  );
  const adaptedWithRuntimeId: IAdaptedUnit = {
    ...adapted,
    id: entry.unitId,
    side,
    position: entry.startHex ?? adapted.position,
    facing,
  };
  const gameUnit: IGameUnit = {
    ...buildHostGameUnitFromAdapted(
      entry,
      side,
      adaptedWithRuntimeId,
      optionalRules,
    ),
    ...(entry.arrivesOnTurn && { arrivesOnTurn: entry.arrivesOnTurn }),
    ...(entry.startAboard && { startAboard: entry.startAboard }),
  };
  // With campaign fatigue on, an opponent or ally is a rested crew that tires too.
  const tired: IGameUnit = fatigue
    ? {
        ...gameUnit,
        crewFatigue: {
          points: record?.fatiguePoints ?? 0,
          ...(adapted.crewSlots && { slots: adapted.crewSlots }),
          ...(entry.arrivesOnTurn && { fromArrival: true as const }),
        },
      }
    : gameUnit;
  return {
    adapted: adaptedWithRuntimeId,
    gameUnit: record
      ? {
          ...tired,
          name: record.name,
          pilotRef: record.pilotId ?? gameUnit.pilotRef,
          ...record.skills,
          ...(record.crewSkills && { crewSkills: record.crewSkills }),
          ...record.pilotAbilities,
          ...(record.pilotToughness && {
            pilotToughness: record.pilotToughness,
          }),
          campaignCondition: battleCondition(adaptedWithRuntimeId, record),
        }
      : {
          ...tired,
          name: entry.name ?? designName(entry, gameUnit),
          ...(entry.playedBy && { playedBy: entry.playedBy }),
        },
  };
}

/** A co-op mission's opponents and allies are stored without a name. */
function designName(
  entry: IMatchUnitBootstrapEntry,
  { name }: IGameUnit,
): string {
  return nameMatchUnits([entry])[0]?.name ?? name;
}

function buildHostBootstrapLinkage(meta: IMatchMeta): IBattleLaunchLinkage {
  const campaignId =
    meta.coopMission?.campaignId ?? meta.coopCampaign?.campaignId ?? null;
  return {
    campaignId,
    contractId: meta.config.contractId ?? null,
    scenarioId: meta.config.scenarioId ?? null,
    encounterId: meta.config.encounterId ?? null,
  };
}

function copyAuthorizedOptionalRules(
  rules: readonly string[] | undefined,
): readonly string[] {
  return Array.isArray(rules)
    ? rules.filter((rule): rule is string => typeof rule === 'string')
    : [];
}

/**
 * Re-validate the frozen settings bound at creation as a detached, frozen
 * copy. Bound flags cannot shadow a typed choice. Absent stays absent.
 */
function parseBoundHouseRules(
  config: IMatchMeta['config'],
  optionalRules: readonly string[],
): RecordedHouseRules | undefined {
  if (config.houseRules === undefined) return undefined;
  const parsed = recordedHouseRulesSchema.safeParse(config.houseRules);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TypeError(`Invalid bootstrap houseRules: ${details}`);
  }
  validateBattleFlags(optionalRules);
  return parsed.data;
}

/**
 * Going into a tunnel is an order of the player whose unit it is, and its exit
 * a secret of one side from one other. A co-op campaign session names no owners
 * of its units, so there any player could send a teammate's below.
 */
function assertTunnelsAllowed(
  { coopCampaign }: IMatchMeta,
  freeForAll: boolean,
): void {
  if (freeForAll) throw new TypeError('Tunnels need a battle of two sides.');
  if (coopCampaign)
    throw new TypeError('Tunnels need a player for every unit.');
}

/**
 * `pinnedCustomVersions` (unit id -> library version), `assignedDesigns`
 * (unit id -> verified stored copy) and `unitRecords` (unit id -> saved
 * condition) come only from server admission; a pinned unit reads that exact
 * revision or fails, an assigned unit adapts its copy without reading the
 * library or catalog, and a unit with a record starts in that condition.
 */
export async function buildMatchHostBootstrapFromMeta(
  meta: IMatchMeta,
  options: {
    readonly diceSeed?: number;
    readonly pinnedCustomVersions?: ReadonlyMap<string, number>;
    readonly assignedDesigns?: ReadonlyMap<string, BoundAssignedDesign>;
    readonly unitRecords?: CoopUnitRecords;
    readonly preferOpenStarts?: boolean;
  } = {},
): Promise<IMatchHostBootstrap> {
  const environmentalConditions = parseBootstrapEnvironmentalConditions(
    meta.config.environmentalConditions,
  );
  const optionalRules = copyAuthorizedOptionalRules(meta.config.optionalRules);
  const houseRules = parseBoundHouseRules(meta.config, optionalRules);
  const entries = meta.unitBootstrap ?? [];
  // Admission records points for every player unit of a fatigue campaign.
  const fatigue = [...(options.unitRecords?.values() ?? [])].some(
    (record) => record.fatiguePoints !== undefined,
  );
  const freeForAll = isFreeForAll(entries.map(({ side }) => side as GameSide));
  if (optionalRules.includes(MEKSTATION_TUNNELS))
    assertTunnelsAllowed(meta, freeForAll);
  const adapted = await Promise.all(
    entries.map((entry) =>
      adaptBootstrapUnit(
        entry,
        options.pinnedCustomVersions?.get(entry.unitId),
        options.assignedDesigns?.get(entry.unitId),
        options.unitRecords?.get(entry.unitId),
        optionalRules,
        fatigue,
        freeForAll,
        hidesInformation(meta.config),
      ),
    ),
  );
  const playerUnits = adapted
    .filter((entry) => entry.gameUnit.side === GameSide.Player)
    .map((entry) => entry.adapted);
  // The units of every side after the first; each keeps its own side.
  const opponentUnits = adapted
    .filter((entry) => entry.gameUnit.side !== GameSide.Player)
    .map((entry) => entry.adapted);

  const { mapRadius, terrain, mapNumber, board, onGeneratedMap, mission } =
    meta.config;
  const grid = createEncounterGrid({
    ...sizeOfMap({ radius: mapRadius, board }),
    terrain,
    mapNumber,
    board,
    mission,
  });
  const sides = adapted.map(({ gameUnit }) => gameUnit);
  const deployRow = meta.config.fogOfWar
    ? hiddenDeployRow(mapRadius, battleSides(sides).length)
    : convoyDeployRow(mission, mapRadius);
  // The simulation seed above is public and the same in every match, so the
  // fields take a private one, like the dice. They are drawn once: recovery
  // reads them from the stored opening.
  const minefields = meta.config.minefields
    ? layMinefields(
        grid,
        options.diceSeed ?? randomInt(2 ** 32),
        minefieldSettingSchema.parse(meta.config.minefields),
        deployRow,
        freeForAll
          ? freeForAllPlacements(sides, mapRadius, undefined, deployRow).map(
              ({ position }) => position,
            )
          : undefined,
      )
    : undefined;

  // Each condition the match carries is its own token; a battle has them all.
  const { crippleThreshold, forceRetreat, customObjective } = meta.config;
  const victoryConditions = [
    ...(crippleThreshold !== undefined
      ? [crippleVictoryToken(crippleThreshold)]
      : []),
    ...(forceRetreat ? [RETREAT_VICTORY_TOKEN] : []),
    ...(customObjective !== undefined
      ? [customVictoryToken(customObjective)]
      : []),
    ...(mission ? [missionVictoryToken(mission)] : []),
  ];

  return {
    sequencedTurns: true,
    // A mission says it with its launch, a hosted match in its settings.
    preferOpenStarts: options.preferOpenStarts ?? (board && onGeneratedMap),
    ...(minefields && { minefields }),
    ...(meta.config.fogOfWar && {
      hidden: {
        fogOfWar: true,
        deployRow,
        ...(meta.config.fogDetail && { fogDetail: meta.config.fogDetail }),
      },
    }),
    mapRadius: meta.config.mapRadius,
    turnLimit: meta.config.turnLimit,
    random: new SeededRandom(DEFAULT_SERVER_RANDOM_SEED),
    grid,
    playerUnits,
    opponentUnits,
    gameUnits: withForceLeaders(
      adapted.map((entry) => entry.gameUnit),
      ({ id }) => options.unitRecords?.get(id)?.isCommander === true,
    ),
    linkage: buildHostBootstrapLinkage(meta),
    optionalRules,
    ...(victoryConditions.length > 0 && { victoryConditions }),
    ...(environmentalConditions !== undefined
      ? { environmentalConditions }
      : {}),
    matchId: meta.matchId,
    ...(houseRules !== undefined ? { houseRules } : {}),
    diceSeed: options.diceSeed,
  };
}

function isEngineRecoveredUnit(gameUnit: IGameUnit): boolean {
  return (
    gameUnit.customUnitDefinition !== undefined ||
    isCustomCombatReference(gameUnit.unitRef)
  );
}

/** The co-op metadata that locates each bound built-in's assigned copy. */
export type RecoveredCoopAssignments = Pick<
  IMatchCoopMission,
  'campaignId' | 'assignedCatalogUnits'
>;

/**
 * Reads one bound built-in's assigned copy. The default
 * (`readAssignedDesign`) reads the server's campaign database; a caller
 * holding another handle (a verified copy) passes its own reader.
 */
export type ReadAssignedDesign = NonNullable<
  Parameters<typeof readRecordedCatalogDesigns>[2]
>;

/**
 * Adapted state per unit, in session order. Custom units take the engine path.
 * Catalog units come from the files on disk because boot recovery runs before
 * server.js listens; a `mission` listed built-in uses its verified assigned
 * copy. A listed copy that is missing or changed throws; it never reads the
 * catalog.
 */
export async function deriveServerAdaptedUnits(
  session: IGameSession,
  readCustom: ReadCustomCombatDefinition = readServerCustomCombatDefinition,
  mission?: RecoveredCoopAssignments,
  readAssigned?: ReadAssignedDesign,
): Promise<IAdaptedUnit[]> {
  const catalogUnits = session.units.filter(
    (unit) => !isEngineRecoveredUnit(unit),
  );
  const assigned =
    mission === undefined
      ? new Map<string, BoundAssignedDesign>()
      : readRecordedCatalogDesigns(
          mission,
          new Map(catalogUnits.map((unit) => [unit.id, unit.unitRef])),
          readAssigned,
        );
  const engineUnits = await deriveAdaptedUnitsFromSession(
    { ...session, units: session.units.filter(isEngineRecoveredUnit) },
    readCustom,
  );
  const engineById = new Map(engineUnits.map((unit) => [unit.id, unit]));
  const catalog = getNodeCanonicalUnitService();
  const secret = hidesInformation(session.config);
  const adapted: IAdaptedUnit[] = [];
  for (const gameUnit of session.units) {
    if (isEngineRecoveredUnit(gameUnit)) {
      const unit = engineById.get(gameUnit.id);
      if (unit) adapted.push(unit);
      continue;
    }
    const copy = assigned.get(gameUnit.id);
    if (copy) {
      const unit = adaptAssignedConstruction(gameUnit.unitRef, copy, {
        secret,
        side: gameUnit.side,
      });
      adapted.push({ ...unit, id: gameUnit.id });
      continue;
    }
    const fullUnit = catalog.getByIdSync(gameUnit.unitRef);
    if (fullUnit === null) {
      if (!secret)
        logger.warn(
          `[matchUnitBootstrap] unit '${gameUnit.id}' ` +
            'not found in the server canonical catalog - skipping',
        );
      continue;
    }
    adapted.push({
      ...adaptUnitFromData(fullUnit, { side: gameUnit.side, secret }),
      id: gameUnit.id,
    });
  }
  return adapted;
}

/**
 * A producer-3 opening records its `config.seed`, which is public while
 * hosted dice are private, so a session recovered without a roller refuses;
 * the host rebuilds it on its own capture. Older producers keep their
 * recorded reseed rule.
 */
const refuseUntrustedRecoveryRoll: D6Roller = () => {
  throw new Error('A recovered match rolls only on its trusted host dice');
};

function defaultRecoveryRoller(session: IGameSession): D6Roller | undefined {
  if (
    readLogReplayFidelityVersion(session.events) >=
    RECORDED_BATTLE_RELEASE.writer
  )
    return refuseUntrustedRecoveryRoll;
  const seed = session.config.seed;
  return typeof seed === 'number' && Number.isFinite(seed)
    ? new SeededD6Roller(seed).asD6Roller()
    : undefined;
}

/** Optional overrides for server session recovery without mutating config. */
export interface IRecoverServerInteractiveSessionOptions {
  readonly randomSeed?: number;
  /** The assigned-copy reader for `mission`'s bound built-ins. */
  readonly readAssigned?: ReadAssignedDesign;
}

/**
 * Recovers the session with disk-read units and the reseed rule of
 * `InteractiveSession.fromSessionAsync` (explicit randomSeed, else config.seed
 * when finite, else legacy 0xc0ffee). An explicit `d6Roller` is used as given;
 * without one, a producer-3 session never rolls on its public seed.
 */
export async function recoverServerInteractiveSession(
  session: IGameSession,
  readCustom: ReadCustomCombatDefinition = readServerCustomCombatDefinition,
  d6Roller?: D6Roller,
  mission?: RecoveredCoopAssignments,
  options?: IRecoverServerInteractiveSessionOptions,
): Promise<InteractiveSession> {
  const validatedEnvironmentalConditions =
    parseBootstrapEnvironmentalConditions(
      session.config.environmentalConditions,
    );
  const validatedSession: IGameSession =
    validatedEnvironmentalConditions === undefined
      ? session
      : {
          ...session,
          config: {
            ...session.config,
            environmentalConditions: validatedEnvironmentalConditions,
          },
        };
  const adapted = await deriveServerAdaptedUnits(
    validatedSession,
    readCustom,
    mission,
    options?.readAssigned,
  );
  return InteractiveSession.fromHydratedSession(validatedSession, {
    random: new SeededRandom(
      resolveRecoveredRandomSeed(
        validatedSession.config.seed,
        options?.randomSeed,
      ),
    ),
    d6Roller: d6Roller ?? defaultRecoveryRoller(validatedSession),
    playerUnits: adapted.filter((unit) => unit.side === GameSide.Player),
    opponentUnits: adapted.filter((unit) => unit.side !== GameSide.Player),
  });
}

/**
 * The readers a stored-match recovery may take explicitly. Each absent one
 * is the live server's: the custom library, the campaign database, and no
 * roller (a producer-3 session then refuses to roll).
 */
export interface IStoredMatchRecoveryReaders {
  readonly readCustom?: ReadCustomCombatDefinition;
  readonly readAssigned?: ReadAssignedDesign;
  /** Explicit trusted-host or local dice, used as given. */
  readonly d6Roller?: D6Roller;
}

/**
 * A stored match's recovery, the one owner for every server recovery fold:
 * co-op bound built-ins read their assigned copies, and a producer-3 session
 * rolls only on its trusted host's dice. A seat the match was launched with
 * whose catalog design is gone refuses, as a missing assigned copy does.
 */
export async function recoverStoredMatchSession(
  session: IGameSession,
  meta?: Pick<IMatchMeta, 'coopMission' | 'unitBootstrap'>,
  readers: IStoredMatchRecoveryReaders = {},
): Promise<InteractiveSession> {
  const recovered = await recoverServerInteractiveSession(
    session,
    readers.readCustom,
    readers.d6Roller,
    meta?.coopMission,
    { readAssigned: readers.readAssigned },
  );
  const lost = meta?.unitBootstrap?.find(
    ({ unitId }) => recovered.getMovementCapability(unitId) === null,
  );
  if (lost)
    throw new Error(
      `Design of unit ${lost.unitId} is missing from the server catalog.`,
    );
  return recovered;
}
