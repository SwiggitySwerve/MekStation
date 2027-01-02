import { z } from 'zod';

import type { IEncounterWithRawForceIds } from '@/services/encounter/EncounterRepository.types';

import { recalculateEncounterLifecycleStatus } from '@/services/encounter/EncounterLifecycle';
import {
  type IEncounter,
  type ICreateEncounterInput,
  type IMapConfiguration,
  type IVictoryCondition,
  DEFAULT_VICTORY_CONDITIONS,
  type IOpForConfig,
  type IForceReference,
  type IUpdateEncounterInput,
  EncounterStatus,
  type ScenarioTemplateType,
  TerrainPreset,
  SCENARIO_TEMPLATES,
} from '@/types/encounter';
import { mapNumberSchema } from '@/types/gameplay/BattleLimits';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import {
  arrivalTurnsSchema,
  startAboardSchema,
} from '@/utils/gameplay/arrivalTurn';
import {
  battlefieldOriginSchema,
  originOf,
} from '@/utils/gameplay/battlefield/origin';
import {
  importedBoardError,
  UNREADABLE_BOARD,
} from '@/utils/gameplay/importedBoard';
import { nearestHexagon } from '@/utils/gameplay/mapRadii';
import { minefieldSettingSchema } from '@/utils/gameplay/minefields/minefieldSetting';
import { mapPlaceSchema } from '@/utils/gameplay/sandboxSetup';
import { logger } from '@/utils/logger';

import { getSQLiteService } from '../persistence/SQLiteService';

export interface EncounterRow {
  id: string;
  name: string;
  description: string | null;
  status: string;
  template: string | null;
  player_force_json: string | null;
  opponent_force_json: string | null;
  opfor_config_json: string | null;
  map_config_json: string;
  victory_conditions_json: string;
  optional_rules_json: string;
  game_session_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * A stored board that fails the check is left out and reported in
 * `boardError`; its text stays in the row. An origin that cannot be read is
 * left out alone, as it is only a label.
 */
function readMapConfig(row: EncounterRow): IMapConfiguration {
  const stored = JSON.parse(row.map_config_json) as IMapConfiguration;
  const reason = stored.board ? importedBoardError(stored.board) : undefined;
  if (reason) {
    logger.warn(`Encounter ${row.id}: ${reason}`);
    return {
      ...stored,
      board: undefined,
      origin: undefined,
      boardError: UNREADABLE_BOARD,
    };
  }
  const { origin, ...unlabelled } = stored;
  return origin === undefined ||
    battlefieldOriginSchema.safeParse(origin).success
    ? stored
    : unlabelled;
}

/**
 * The board keys of an update's `map_config_json`. `null` or another terrain
 * takes the board and its origin away, and the size of a long or wide board
 * with it, as a preset is a hexagon. A new board has only the origin sent with it. A stored board that cannot be read is kept as its text is.
 */
function storedGround(
  existing: IMapConfiguration,
  input: Partial<IMapConfiguration>,
  storedText: string,
): Partial<IMapConfiguration> {
  const otherTerrain =
    input.terrain !== undefined && input.terrain !== existing.terrain;
  if (input.board === null || (input.board === undefined && otherTerrain)) {
    const { board: taken } = JSON.parse(storedText) as IMapConfiguration;
    // A page that sends all its settings sends the radius of that board too.
    const { radius = existing.radius } = input;
    return taken?.halfWidth !== undefined && radius === existing.radius
      ? { radius: nearestHexagon(radius) }
      : {};
  }
  const board = input.board ?? existing.board;
  if (!board) {
    if (!existing.boardError) return {};
    const kept = JSON.parse(storedText) as IMapConfiguration;
    return { board: kept.board, radius: kept.radius, origin: kept.origin };
  }
  const sent =
    input.board || input.origin !== undefined ? input.origin : existing.origin;
  const origin = originOf(board, sent);
  // A board is cut to its own radius, so no other radius can apply.
  return { board, radius: board.radius, ...(origin && { origin }) };
}

export function rowToEncounter(row: EncounterRow): IEncounter {
  const playerForce = row.player_force_json
    ? (JSON.parse(row.player_force_json) as IForceReference)
    : undefined;
  const opponentForce = row.opponent_force_json
    ? (JSON.parse(row.opponent_force_json) as IForceReference)
    : undefined;
  const opForConfig = row.opfor_config_json
    ? (JSON.parse(row.opfor_config_json) as IOpForConfig)
    : undefined;
  const mapConfig = readMapConfig(row);
  const storedConditions = JSON.parse(
    row.victory_conditions_json,
  ) as IVictoryCondition[];
  const optionalRules = JSON.parse(row.optional_rules_json) as string[];

  const encounter: IEncounter = {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    status: row.status as EncounterStatus,
    template: row.template as ScenarioTemplateType | undefined,
    playerForce,
    opponentForce,
    opForConfig,
    mapConfig,
    victoryConditions: storedConditions.length
      ? storedConditions
      : DEFAULT_VICTORY_CONDITIONS,
    optionalRules,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    gameSessionId: row.game_session_id ?? undefined,
  };
  // Older versions saved an encounter without a template with no condition,
  // and so as a draft that could never start.
  return storedConditions.length === 0 &&
    encounter.status === EncounterStatus.Draft
    ? { ...encounter, status: recalculateEncounterLifecycleStatus(encounter) }
    : encounter;
}

/** The stored force ids, taken before hydration empties a reference to a
 * deleted force; null for a slot that stores none. */
export function extractRawForceIds(
  row: EncounterRow,
): Omit<IEncounterWithRawForceIds, 'soloOperation'> {
  const encounter = rowToEncounter(row);
  const storedId = (force?: IForceReference | null) =>
    typeof force?.forceId === 'string' ? force.forceId : null;
  return {
    encounter,
    rawForceIds: {
      playerForceId: storedId(encounter.playerForce),
      opponentForceId: storedId(encounter.opponentForce),
    },
  };
}

export function buildEncounterUpdateParts(
  existing: IEncounter,
  input: IUpdateEncounterInput,
  now: string,
  /** The row's `map_config_json` as it is stored. */
  storedMapConfig: string,
): { updates: string[]; params: (string | null)[] } {
  const updates: string[] = ['updated_at = ?'];
  const params: (string | null)[] = [now];

  if (input.name !== undefined) {
    updates.push('name = ?');
    params.push(input.name);
  }
  if (input.description !== undefined) {
    updates.push('description = ?');
    params.push(input.description ?? null);
  }
  if (input.playerForceId !== undefined) {
    updates.push('player_force_json = ?');
    params.push(serializeForceReference(input.playerForceId));
  }
  if (input.opponentForceId !== undefined) {
    updates.push('opponent_force_json = ?');
    params.push(serializeForceReference(input.opponentForceId));
  }
  if (input.opForConfig !== undefined) {
    updates.push('opfor_config_json = ?');
    params.push(input.opForConfig ? JSON.stringify(input.opForConfig) : null);
  }
  if (input.mapConfig !== undefined) {
    updates.push('map_config_json = ?');
    const {
      minefields,
      hiddenInformation,
      board: _board,
      origin: _origin,
      boardError: _boardError,
      place,
      arrivals,
      onGround,
      aboard,
      ...mapConfig
    } = {
      ...existing.mapConfig,
      ...input.mapConfig,
    };
    // None is stored as no key at all, like every encounter before mines.
    params.push(
      JSON.stringify({
        ...mapConfig,
        mapNumber: mapNumberSchema.optional().parse(mapConfig.mapNumber),
        ...(minefields && {
          minefields: minefieldSettingSchema.parse(minefields),
        }),
        ...(hiddenInformation && {
          hiddenInformation: z.enum(FOG_DETAILS).parse(hiddenInformation),
        }),
        ...(place && { place: mapPlaceSchema.parse(place) }),
        ...(arrivals &&
          Object.keys(arrivals).length > 0 && {
            arrivals: arrivalTurnsSchema.parse(arrivals),
          }),
        ...(onGround &&
          onGround.length > 0 && {
            onGround: z.array(z.string()).parse(onGround),
          }),
        ...(aboard &&
          Object.keys(aboard).length > 0 && {
            aboard: startAboardSchema.parse(aboard),
          }),
        ...storedGround(existing.mapConfig, input.mapConfig, storedMapConfig),
      }),
    );
  }
  if (input.victoryConditions !== undefined) {
    updates.push('victory_conditions_json = ?');
    params.push(JSON.stringify(input.victoryConditions));
  }
  if (input.optionalRules !== undefined) {
    updates.push('optional_rules_json = ?');
    params.push(JSON.stringify(input.optionalRules));
  }

  return { updates, params };
}

function serializeForceReference(forceId: string | null): string | null {
  if (!forceId) return null;
  return JSON.stringify({
    forceId,
    forceName: '',
    totalBV: 0,
    unitCount: 0,
  } satisfies IForceReference);
}

/** Every encounter whose player or opponent slot stores this force id,
 * player-slot matches first. */
export function encounterIdsReferencingForce(
  forceId: string,
): readonly string[] {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT id FROM encounters
       WHERE json_extract(player_force_json, '$.forceId') = @forceId
          OR json_extract(opponent_force_json, '$.forceId') = @forceId
       ORDER BY json_extract(player_force_json, '$.forceId') IS @forceId DESC,
         rowid`,
    )
    .pluck()
    .all({ forceId }) as string[];
}

export function clearEncounterForceReferenceRows(
  forceId: string,
  recalculateStatus: (id: string) => void,
): { affectedEncounterIds: readonly string[] } {
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();

  const affectedIds = encounterIdsReferencingForce(forceId);
  if (affectedIds.length === 0) {
    return { affectedEncounterIds: [] };
  }

  db.transaction(() => {
    for (const side of ['player', 'opponent']) {
      db.prepare(
        `UPDATE encounters
         SET ${side}_force_json = NULL, updated_at = ?
         WHERE json_extract(${side}_force_json, '$.forceId') = ?`,
      ).run(now, forceId);
    }

    for (const id of affectedIds) {
      recalculateStatus(id);
    }
  })();

  return { affectedEncounterIds: affectedIds };
}

const DEFAULT_MAP_CONFIG: IMapConfiguration = {
  radius: 6,
  terrain: TerrainPreset.Clear,
  playerDeploymentZone: 'south',
  opponentDeploymentZone: 'north',
};

export function insertEncounterRow(
  input: ICreateEncounterInput,
  id: string,
  now: string,
): void {
  const db = getSQLiteService().getDatabase();
  let mapConfig = DEFAULT_MAP_CONFIG;
  let victoryConditions = DEFAULT_VICTORY_CONDITIONS;

  if (input.template) {
    const template = SCENARIO_TEMPLATES.find((t) => t.type === input.template);
    if (template) {
      mapConfig = template.defaultMapConfig;
      victoryConditions = template.defaultVictoryConditions;
    }
  }

  db.prepare(
    `INSERT INTO encounters (
      id, name, description, status, template,
      map_config_json, victory_conditions_json, optional_rules_json,
      created_at, updated_at
    )
    VALUES (
      @id, @name, @description, @status, @template,
      @mapConfig, @victoryConditions, '[]',
      @now, @now
    )`,
  ).run({
    id,
    name: input.name,
    description: input.description ?? null,
    status: EncounterStatus.Draft,
    template: input.template ?? null,
    mapConfig: JSON.stringify(mapConfig),
    victoryConditions: JSON.stringify(victoryConditions),
    now,
  });
}
