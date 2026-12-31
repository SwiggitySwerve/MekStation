import type { IEncounter } from '@/types/encounter';

import { hashState, toCanonicalJson } from '@/utils/events/hashUtils';

/** Compare the battle and the settings this action replaces. Renaming is harmless. */
export function generatedOpponentTarget(encounter: IEncounter): string {
  return hashState(scenarioInputs(encounter));
}

function scenarioInputs(encounter: IEncounter) {
  return {
    id: encounter.id,
    createdAt: encounter.createdAt,
    gameSessionId: encounter.gameSessionId,
    opponent:
      encounter.opponentForce === null
        ? null
        : encounter.opponentForce?.forceId,
    opForConfig: encounter.opForConfig,
    mapConfig: encounter.mapConfig,
  };
}

export const OPPONENT_CHANGED =
  'The opponent or map changed. Generate a new scenario.';

/** Name only differences visible on the refreshed encounter. */
export function changedScenarioInputs(
  before: IEncounter,
  current?: IEncounter,
): 'map' | 'opponent' | 'both' | 'encounter' {
  if (
    !current ||
    current.id !== before.id ||
    current.createdAt !== before.createdAt
  )
    return 'encounter';
  const previous = scenarioInputs(before);
  const next = scenarioInputs(current);
  const map =
    toCanonicalJson(previous.mapConfig) !== toCanonicalJson(next.mapConfig);
  const opponent =
    previous.opponent !== next.opponent ||
    toCanonicalJson(previous.opForConfig) !== toCanonicalJson(next.opForConfig);
  if (map && opponent) return 'both';
  if (map) return 'map';
  return opponent ? 'opponent' : 'encounter';
}
