import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { IMinefieldSetting } from '@/utils/gameplay/minefields/minefieldSetting';

import { VictoryConditionType, type IEncounter } from '@/types/encounter';
import { DEFAULT_CRIPPLE_THRESHOLD } from '@/utils/gameplay/objectives/crippleCondition';

/** Most units one co-op mission match holds, the enemy included. */
export const COOP_MISSION_UNIT_LIMIT = 24;

/** Turn limit a co-op mission match uses when no victory condition names one. */
const COOP_MISSION_DEFAULT_TURN_LIMIT = 20;

export interface ICoopMissionMatchConfig {
  readonly mapRadius: number;
  readonly turnLimit: number;
  readonly optionalRules: readonly string[];
  /** Set when the encounter uses the Cripple victory condition. */
  readonly crippleThreshold?: number;
  /** Set when the encounter uses the Force Enemy Retreat condition. */
  readonly forceRetreat?: true;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly minefields?: IMinefieldSetting;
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
  return {
    mapRadius: encounter.mapConfig.radius,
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
 * equals that config. Terrain and deployment zones are not part of a match and
 * stay as `encounter` has them.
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
