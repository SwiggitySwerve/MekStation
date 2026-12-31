import type { IEncounter } from '@/types/encounter';

import { hashState } from '@/utils/events/hashUtils';

/** Compare the battle and the settings this action replaces. Renaming is harmless. */
export function generatedOpponentTarget(encounter: IEncounter): string {
  return hashState({
    id: encounter.id,
    createdAt: encounter.createdAt,
    gameSessionId: encounter.gameSessionId,
    opponent:
      encounter.opponentForce === null
        ? null
        : encounter.opponentForce?.forceId,
    opForConfig: encounter.opForConfig,
    mapConfig: encounter.mapConfig,
  });
}

export const OPPONENT_CHANGED =
  'The opponent or map changed. Generate a new scenario.';
