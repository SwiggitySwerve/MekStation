import { useCallback, useEffect, useState } from 'react';

import { type IEncounter, EncounterStatus } from '@/types/encounter';
import { logger } from '@/utils/logger';

import type {
  IFoundBattles,
  IUnfinishedBattle,
  IUnfinishedSearch,
} from './unfinishedBattles';

export interface IUnfinishedBattles {
  /** `null` while none has been read yet. */
  readonly battles: readonly IUnfinishedBattle[] | null;
  /** Some could not be read; `retry` reads them again. */
  readonly incomplete: boolean;
  readonly retry: () => void;
}

/** The battles a player can go back to, read again when the search changes. */
export function useUnfinishedBattles({
  limit,
  encounterIds,
}: IUnfinishedSearch): IUnfinishedBattles {
  const [found, setFound] = useState<IFoundBattles | null>(null);
  const [attempt, setAttempt] = useState(0);
  const wanted = encounterIds && JSON.stringify(encounterIds);

  useEffect(() => {
    let active = true;
    const only = wanted ? (JSON.parse(wanted) as string[]) : undefined;
    void (async () => {
      let next: IFoundBattles = { battles: [], incomplete: false };
      try {
        // A browser without storage has none.
        if (only?.length !== 0 && typeof indexedDB !== 'undefined') {
          // It brings the campaign store, which the page can draw without.
          const { findUnfinishedBattles } = await import('./unfinishedBattles');
          next = await findUnfinishedBattles({ limit, encounterIds: only });
        }
      } catch (error) {
        logger.warn('Could not read the unfinished battles', error);
        next = { battles: [], incomplete: true };
      }
      if (active) setFound(next);
    })();
    return () => {
      active = false;
    };
  }, [limit, wanted, attempt]);

  return {
    battles: found?.battles ?? null,
    incomplete: found?.incomplete ?? false,
    retry: useCallback(() => setAttempt((count) => count + 1), []),
  };
}

/** The battles to go back to among these encounters, by encounter id. */
export function useRunningBattles(
  encounters: readonly IEncounter[],
): ReadonlyMap<string, IUnfinishedBattle> {
  const { battles } = useUnfinishedBattles({
    encounterIds: encounters
      .filter(({ status }) => status === EncounterStatus.Launched)
      .map(({ id }) => id),
  });
  return new Map(
    battles?.flatMap((battle) =>
      battle.encounterId ? [[battle.encounterId, battle] as const] : [],
    ),
  );
}
