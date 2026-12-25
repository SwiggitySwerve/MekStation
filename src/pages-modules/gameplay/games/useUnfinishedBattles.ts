import { useEffect, useState } from 'react';

import { type IEncounter, EncounterStatus } from '@/types/encounter';
import { logger } from '@/utils/logger';

import {
  findUnfinishedBattles,
  type IUnfinishedBattle,
  type IUnfinishedSearch,
} from './unfinishedBattles';

const NONE: readonly IUnfinishedBattle[] = [];

/**
 * The battles a player can go back to, read again when the search changes.
 * `null` while none has been read yet. A browser without storage has none.
 */
export function useUnfinishedBattles({
  limit,
  encounterIds,
}: IUnfinishedSearch): readonly IUnfinishedBattle[] | null {
  const [battles, setBattles] = useState<readonly IUnfinishedBattle[] | null>(
    null,
  );
  const wanted = encounterIds && JSON.stringify(encounterIds);

  useEffect(() => {
    let active = true;
    const only = wanted ? (JSON.parse(wanted) as string[]) : undefined;
    void (async () => {
      let found = NONE;
      try {
        if (only?.length !== 0)
          found = await findUnfinishedBattles({ limit, encounterIds: only });
      } catch (error) {
        logger.warn('Could not read the unfinished battles', error);
      }
      if (active) setBattles(found);
    })();
    return () => {
      active = false;
    };
  }, [limit, wanted]);

  return battles;
}

/** The battles to go back to among these encounters, by encounter id. */
export function useRunningBattles(
  encounters: readonly IEncounter[],
): ReadonlyMap<string, IUnfinishedBattle> {
  const battles = useUnfinishedBattles({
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
