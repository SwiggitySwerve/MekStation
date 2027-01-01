import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type { IMinefieldSetting } from '@/utils/gameplay/minefields/minefieldSetting';

import {
  CUSTOM_OBJECTIVE_MAX_LENGTH,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IImportedBoard,
  type IVictoryCondition,
} from '@/types/encounter';
import { assertUsableBoard } from '@/utils/gameplay/importedBoard';
import { DEFAULT_CRIPPLE_THRESHOLD } from '@/utils/gameplay/objectives/crippleCondition';

/** Turn limit a co-op mission match uses when no victory condition names one. */
const COOP_MISSION_DEFAULT_TURN_LIMIT = 20;

export interface ICoopMissionMatchConfig {
  readonly mapRadius: number;
  /** The terrain preset; absent: open ground, or the `board`. */
  readonly terrain?: TerrainPreset;
  /** Another map of that terrain; absent: the usual one. */
  readonly mapNumber?: number;
  readonly board?: IImportedBoard;
  readonly turnLimit: number;
  readonly optionalRules: readonly string[];
  /** Set when the encounter uses the Cripple victory condition. */
  readonly crippleThreshold?: number;
  /** Set when the encounter uses the Force Enemy Retreat condition. */
  readonly forceRetreat?: true;
  /** The Custom Objective condition's description; absent: none. */
  readonly customObjective?: string;
  /** The Mission condition; absent: none. */
  readonly mission?: EncounterMission;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly minefields?: IMinefieldSetting;
}

export function customMissionObjective(
  conditions: IEncounter['victoryConditions'],
): IVictoryCondition | undefined {
  return conditions.find(({ type }) => type === VictoryConditionType.Custom);
}

/**
 * The encounter settings a co-op mission match is created from. The browser
 * sends them when it creates the match, and the hosted-link route compares
 * the repository encounter against the stored match through the same rule.
 */
export function coopMissionMatchConfig(
  encounter: Pick<
    IEncounter,
    'mapConfig' | 'victoryConditions' | 'optionalRules'
  >,
): ICoopMissionMatchConfig {
  const cripple = encounter.victoryConditions.find(
    ({ type }) => type === VictoryConditionType.Cripple,
  );
  const custom = customMissionObjective(encounter.victoryConditions);
  const mission = encounter.victoryConditions.find(
    ({ type }) => type === VictoryConditionType.Mission,
  )?.mission;
  assertUsableBoard(encounter.mapConfig);
  const { terrain, mapNumber, board } = encounter.mapConfig;
  return {
    mapRadius: encounter.mapConfig.radius,
    ...(board
      ? { board }
      : terrain !== TerrainPreset.Clear && {
          terrain,
          ...(mapNumber && { mapNumber }),
        }),
    turnLimit:
      encounter.victoryConditions.find(
        (condition) => condition.turnLimit !== undefined,
      )?.turnLimit ?? COOP_MISSION_DEFAULT_TURN_LIMIT,
    optionalRules: [...encounter.optionalRules],
    ...(cripple && {
      crippleThreshold: cripple.threshold ?? DEFAULT_CRIPPLE_THRESHOLD,
    }),
    ...(encounter.victoryConditions.some(
      ({ type }) => type === VictoryConditionType.Retreat,
    ) && { forceRetreat: true }),
    ...(mission && { mission }),
    // A description saved longer than the editor takes is cut, not refused.
    ...(custom && {
      customObjective: (custom.description ?? '').slice(
        0,
        CUSTOM_OBJECTIVE_MAX_LENGTH,
      ),
    }),
    ...(encounter.mapConfig.conditions && {
      environmentalConditions: encounter.mapConfig.conditions,
    }),
    ...(encounter.mapConfig.minefields && {
      minefields: encounter.mapConfig.minefields,
    }),
  };
}

/**
 * The inverse of `coopMissionMatchConfig`: `encounter` with the settings a
 * stored match was created from, so `coopMissionMatchConfig` of the result
 * equals that config. Deployment zones are not part of a match and stay as
 * `encounter` has them.
 */
export function coopMissionEncounterSettings(
  config: Omit<ICoopMissionMatchConfig, 'optionalRules'> & {
    readonly optionalRules?: readonly string[];
  },
  encounter: IEncounter,
): IEncounter {
  const defaultLimit = config.turnLimit === COOP_MISSION_DEFAULT_TURN_LIMIT;
  return {
    ...encounter,
    mapConfig: {
      ...encounter.mapConfig,
      radius: config.mapRadius,
      terrain: config.terrain ?? TerrainPreset.Clear,
      mapNumber: config.mapNumber,
      board: config.board ?? null,
      conditions: config.environmentalConditions,
      minefields: config.minefields,
    },
    victoryConditions: [
      ...(config.crippleThreshold === undefined
        ? []
        : [
            {
              type: VictoryConditionType.Cripple,
              threshold: config.crippleThreshold,
            },
          ]),
      ...(config.forceRetreat ? [{ type: VictoryConditionType.Retreat }] : []),
      ...(config.mission
        ? [{ type: VictoryConditionType.Mission, mission: config.mission }]
        : []),
      ...(config.customObjective === undefined
        ? []
        : [
            {
              type: VictoryConditionType.Custom,
              description: config.customObjective,
            },
          ]),
      // No condition reads back as the default turn limit.
      ...(defaultLimit
        ? []
        : [
            {
              type: VictoryConditionType.TurnLimit,
              turnLimit: config.turnLimit,
            },
          ]),
    ],
    optionalRules: [...(config.optionalRules ?? [])],
  };
}
