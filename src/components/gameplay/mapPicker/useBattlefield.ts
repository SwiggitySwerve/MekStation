import { useCallback, useEffect, useState } from 'react';

import type {
  BattlefieldResult,
  IBattlefield,
  IBattlefieldRecipe,
  IGeneratorNeeds,
} from '@/types/battlefield/Battlefield';
import type { IMapChoice } from '@/types/battlefield/MapChoice';

import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { choiceOf } from '@/utils/gameplay/battlefield/siteChoice';
import { logger } from '@/utils/logger';

/** Long enough for "Waiting" to be painted before the map is made. */
const AT_ONCE_MS = 30;
/** A typed number is drawn when the typing pauses. */
const TYPING_MS = 300;

/** A choice and whether its number is still being typed. */
export interface IAskedMap extends IMapChoice {
  readonly typed?: boolean;
}

export interface IDrawnMap {
  /** The last one made; of an earlier choice while `drawing`. */
  readonly result?: BattlefieldResult;
  readonly drawing: boolean;
  /** The last one that can be shown, also after one that failed. */
  readonly shown?: IBattlefield;
  /** The map drawn before this one in this visit. */
  readonly previous?: IMapChoice;
  /** Forgets those drawn after a choice. */
  readonly rewind: (to: IMapChoice) => void;
  /** Makes the same map again, after one that could not be made at all. */
  readonly retry: () => void;
}

const isSameMap = (a: IMapChoice, b: IMapChoice): boolean =>
  recipeText(a.recipe) === recipeText(b.recipe);

/**
 * The map of the choice, made after the screen has drawn the choice, so that
 * the choice never waits for it. Without a choice nothing is made. `needs` of a
 * battle that is no ordinary one must be the same object while they are the
 * same.
 */
export function useBattlefield(
  choice: IAskedMap | undefined,
  needs?: IGeneratorNeeds,
): IDrawnMap {
  const [made, setMade] = useState<{
    readonly of: IBattlefieldRecipe;
    readonly needs?: IGeneratorNeeds;
    readonly attempt: number;
    readonly result: BattlefieldResult;
  }>();
  const [shown, setShown] = useState<IBattlefield>();
  const [drawn, setDrawn] = useState<readonly IMapChoice[]>([]);
  const [attempt, setAttempt] = useState(0);
  const recipe = choice?.recipe;
  const place = choice?.place;
  const levels = choice?.levels;
  const works = choice?.works;
  const delay = choice?.typed ? TYPING_MS : AT_ONCE_MS;

  useEffect(() => {
    if (!recipe) return;
    const timer = setTimeout(() => {
      let result: BattlefieldResult;
      try {
        result = battlefieldOf(recipe, needs);
      } catch (error) {
        // Told by having no faults, so nothing waits for ever.
        logger.error('Map could not be generated:', error);
        result = { ok: false, recipe, faults: [] };
      }
      setMade({ of: recipe, needs, attempt, result });
      if (result.ok) setShown(result.battlefield);
      const now = choiceOf({ recipe, place, levels, works });
      setDrawn((all) => {
        const last = all.at(-1);
        return last && isSameMap(last, now)
          ? [...all.slice(0, -1), now]
          : [...all, now];
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [recipe, place, levels, works, needs, delay, attempt]);

  const rewind = useCallback((to: IMapChoice) => {
    setDrawn((all) => {
      const at = all.findLastIndex((one) => isSameMap(one, to));
      return at < 0 ? all : all.slice(0, at + 1);
    });
  }, []);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const drawing =
    !!recipe &&
    (made?.of !== recipe || made.needs !== needs || made.attempt !== attempt);
  return {
    result: made?.result,
    drawing,
    shown,
    previous: drawing ? undefined : drawn.at(-2),
    rewind,
    retry,
  };
}
