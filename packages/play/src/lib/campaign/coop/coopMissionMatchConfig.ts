/** @spec openspec/specs/coop-campaign-sync/spec.md */
import type { IEncounter } from '@/types/encounter';

/** Turn limit a co-op mission match uses when no victory condition names one. */
export const COOP_MISSION_DEFAULT_TURN_LIMIT = 20;

export interface ICoopMissionMatchConfig {
  readonly mapRadius: number;
  readonly turnLimit: number;
  readonly optionalRules: readonly string[];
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
  return {
    mapRadius: encounter.mapConfig.radius,
    turnLimit:
      encounter.victoryConditions.find(
        (condition) => condition.turnLimit !== undefined,
      )?.turnLimit ?? COOP_MISSION_DEFAULT_TURN_LIMIT,
    optionalRules: [...encounter.optionalRules],
  };
}
