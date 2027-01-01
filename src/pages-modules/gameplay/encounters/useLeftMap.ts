import { useEffect, useRef, useState } from 'react';

import type { IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { movedStartsBoard } from '@/lib/campaign/encounter/missionBoard';
import { logger } from '@/utils/logger';

/**
 * The generated map of a battle whose page offers no map picker, looked at once
 * when its page opens. The page may have been closed while the map was made
 * anew for other start rows (`withMovedStarts`); then the choice is stored with
 * the old map, and the map it should have is handed to `save`. One of another
 * generator version cannot be checked and stays. True until that is known.
 */
export function useLeftMap({
  encounterId,
  config,
  hidden,
  mission,
  isEnabled,
  save,
}: {
  readonly encounterId: string | undefined;
  readonly config: IMapConfiguration | undefined;
  readonly hidden: boolean;
  readonly mission: EncounterMission | undefined;
  readonly isEnabled: boolean;
  readonly save: (map: Pick<IMapConfiguration, 'board' | 'origin'>) => void;
}): boolean {
  const [checked, setChecked] = useState<string>();
  const isDue =
    isEnabled &&
    !!encounterId &&
    checked !== encounterId &&
    !!config?.board &&
    !!config.origin;
  const latest = useRef({ config, hidden, mission, save });
  latest.current = { config, hidden, mission, save };
  useEffect(() => {
    if (!isDue) return undefined;
    let left = false;
    const { config: stored, hidden: hides, mission: about } = latest.current;
    movedStartsBoard(stored!, { hidden: hides, mission: about })
      .then((made) => {
        if (left || !made || 'failed' in made) return;
        // An edit made meanwhile has looked after the map itself.
        if (latest.current.config?.board !== stored!.board) return;
        const { board, origin } = made;
        const before = stored!.origin!;
        if (
          origin.recipe.generatorVersion === before.recipe.generatorVersion &&
          origin.hexesHash !== before.hexesHash
        )
          latest.current.save({ board, origin });
      })
      .catch((error: unknown) =>
        logger.error('The stored map was not checked:', error),
      )
      .finally(() => {
        if (!left) setChecked(encounterId);
      });
    return () => {
      left = true;
    };
  }, [isDue, encounterId]);
  return isDue;
}
