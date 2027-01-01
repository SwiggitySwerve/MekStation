/**
 * The generated map of the scenario under review: drawn when the scenario has
 * none yet, and again for New Map. It is stored on the scenario; a map that
 * cannot be made takes the old one off, so that nothing is fought on it.
 */
import { useCallback, useEffect, useState } from 'react';

import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { type IQuickGameInstance } from '@/types/quickgame';
import { logger } from '@/utils/logger';

/** Long enough for "Drawing" to be painted before the map is made. */
const AT_ONCE_MS = 30;

export interface IQuickGameMap {
  readonly drawing: boolean;
  readonly failed: boolean;
  readonly newMap: () => void;
}

export function useQuickGameMap(
  game: IQuickGameInstance | null,
): IQuickGameMap {
  const setBattlefield = useQuickGameSelector((state) => state.setBattlefield);
  /** The number being drawn. */
  const [asked, setAsked] = useState<number>();
  const [failed, setFailed] = useState(false);
  const chosen = game?.scenarioConfig.battlefield;
  const scenario = game?.scenario;
  const scenarioId = scenario?.id;
  const radius = scenario?.mapPreset.radius;
  const missing = !!chosen && !!scenario && !scenario.battlefield && !failed;
  const config = game?.scenarioConfig;

  useEffect(() => {
    if (missing && asked === undefined) setAsked(newMapNumber());
  }, [missing, asked]);

  useEffect(() => {
    if (asked === undefined || !scenarioId || radius === undefined || !config)
      return;
    let left = false;
    const timer = setTimeout(() => {
      void import('@/lib/quick-game/quickGameBattlefield')
        .then(({ quickGameBattlefield }) =>
          quickGameBattlefield(config, radius, asked),
        )
        .catch((error: unknown) => {
          logger.error('Map could not be generated:', error);
          return undefined;
        })
        .then((made) => {
          if (left) return;
          setBattlefield(scenarioId, made);
          setFailed(!made);
          setAsked(undefined);
        });
    }, AT_ONCE_MS);
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [asked, scenarioId, radius, config, setBattlefield]);

  const newMap = useCallback(() => {
    setFailed(false);
    setAsked(newMapNumber());
  }, []);
  // A scenario without its map is about to be drawn.
  return { drawing: asked !== undefined || missing, failed, newMap };
}
