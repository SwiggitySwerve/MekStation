import { useEffect } from 'react';

import { useEncounterStore } from '@/stores/useEncounterStore';
import { EncounterStatus } from '@/types/encounter';

import { ENDED_MATCH_DELAYS_MS } from './useRecordCoopMissionOutcome';

/**
 * Reads the encounters again once a hosted battle is over, until its encounter
 * is stored as completed. The page then offers the replay without a reload.
 */
export function useReloadFinishedEncounter(
  finished: boolean,
  gameSessionId: string | null | undefined,
): void {
  useEffect(() => {
    if (!finished || !gameSessionId) return;
    let cancelled = false;
    const isStored = () =>
      useEncounterStore
        .getState()
        .encounters.some(
          (one) =>
            one.gameSessionId === gameSessionId &&
            one.status === EncounterStatus.Completed,
        );
    void (async () => {
      for (const delay of ENDED_MATCH_DELAYS_MS) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (cancelled || isStored()) return;
        await useEncounterStore.getState().loadEncounters();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [finished, gameSessionId]);
}
