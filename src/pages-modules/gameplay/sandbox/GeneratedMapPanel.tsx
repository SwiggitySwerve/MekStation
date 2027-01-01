/**
 * The generated map of the sandbox setup: the picture of the map as the battle
 * builds it, and beside it (under it on a narrow screen) the marking row and
 * the settings.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  BattlefieldResult,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { LoadingState, Switch } from '@/components/ui';
import { type IMapMark, removeMapMark } from '@/lib/sandbox/mapMarks';
import { TerrainPreset } from '@/types/encounter';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { previewGround } from '@/utils/gameplay/battlefield/previewGround';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { type MapShape, shapeOf } from '@/utils/gameplay/mapRadii';
import { logger } from '@/utils/logger';

import { GeneratedMapForm } from './GeneratedMapForm';
import { MapReport } from './MapReport';

/** Whether a rating shows the next map, kept in this browser. */
const NEXT_KEY = 'mekstation.sandbox.nextAfterRating';

/** Long enough for "Waiting" to be painted before the map is made. */
const AT_ONCE_MS = 30;
/** A typed number is drawn when the typing pauses. */
const TYPING_MS = 300;

/**
 * The widest map and settings together: as broad as the picture of the shape is
 * at the window's height.
 */
const WIDEST: Readonly<Record<MapShape, string>> = {
  hexagon: 'max-w-[min(64rem,calc((100dvh_-_15rem)*0.87_+_25rem))]',
  long: 'max-w-[calc((100dvh_-_15rem)*1.45_+_25rem)]',
  wide: 'max-w-[calc((100dvh_-_15rem)*1.22_+_25rem)]',
};

/** A new recipe and whether its number is still being typed. */
export interface IRecipeChoice {
  readonly recipe: IBattlefieldRecipe;
  readonly typed?: boolean;
}

/**
 * The map of the chosen recipe, made after the screen has drawn the choice, so
 * that the choice never waits for it. `result` is the last one made and may be
 * of an earlier recipe while `drawing`. Without a choice nothing is made.
 * `previous` is the map drawn before this one in this visit; `rewind` forgets
 * those drawn after a recipe.
 */
export function useBattlefield(choice: IRecipeChoice | undefined): {
  readonly result?: BattlefieldResult;
  readonly drawing: boolean;
  readonly previous?: IBattlefieldRecipe;
  readonly rewind: (to: IBattlefieldRecipe) => void;
} {
  const [made, setMade] = useState<{
    of: IBattlefieldRecipe;
    result: BattlefieldResult;
  }>();
  const [drawn, setDrawn] = useState<readonly IBattlefieldRecipe[]>([]);
  const recipe = choice?.recipe;
  const delay = choice?.typed ? TYPING_MS : AT_ONCE_MS;

  useEffect(() => {
    if (!recipe) return;
    const timer = setTimeout(() => {
      let result: BattlefieldResult;
      try {
        result = battlefieldOf(recipe, undefined);
      } catch (error) {
        // Shown as a map that failed its checks, so nothing waits for ever.
        logger.error('Map could not be generated:', error);
        result = { ok: false, recipe, faults: [] };
      }
      setMade({ of: recipe, result });
      setDrawn((all) => {
        const last = all.at(-1);
        return last && recipeText(last) === recipeText(recipe)
          ? all
          : [...all, recipe];
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [recipe, delay]);

  const rewind = useCallback((to: IBattlefieldRecipe) => {
    setDrawn((all) => {
      const at = all.map(recipeText).lastIndexOf(recipeText(to));
      return at < 0 ? all : all.slice(0, at + 1);
    });
  }, []);
  const drawing = !!recipe && made?.of !== recipe;
  return {
    result: made?.result,
    drawing,
    previous: drawing ? undefined : drawn.at(-2),
    rewind,
  };
}

/** The switch for the next map after a rating, off until it is turned on. */
function useNextAfterRating(): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(NEXT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const change = (next: boolean) => {
    setOn(next);
    try {
      localStorage.setItem(NEXT_KEY, String(next));
    } catch {
      // Kept for this visit only.
    }
  };
  return [on, change];
}

export function GeneratedMapPanel({
  recipe,
  battlefield: { result, drawing, previous, rewind },
  opening,
  onChange,
}: {
  readonly recipe: IBattlefieldRecipe;
  readonly battlefield: ReturnType<typeof useBattlefield>;
  /** The figures of the battle's opening on this map, once checked. */
  readonly opening?: IOpeningFigures;
  readonly onChange: (choice: IRecipeChoice) => void;
}): React.ReactElement {
  const [next, setNext] = useNextAfterRating();
  const [open, setOpen] = useState(false);
  /** The rating that brought up the next map, so it can be taken back. */
  const [rated, setRated] = useState<{
    recipe: IBattlefieldRecipe;
    mark: IMapMark['mark'];
  }>();
  const battlefield = result?.ok ? result.battlefield : undefined;
  const board = useMemo(
    () =>
      battlefield &&
      asImportedBoard(
        battlefield.hexes,
        sizeOf(battlefield.recipe),
        'Generated Map',
      ),
    [battlefield],
  );
  const newMap = () =>
    onChange({ recipe: { ...recipe, seed: newMapNumber() } });
  const goBackTo = (to: IBattlefieldRecipe) => {
    rewind(to);
    onChange({ recipe: to });
  };

  const beside = (
    <>
      {result && (
        <MapReport
          result={result}
          opening={opening}
          drawing={drawing ? recipe.seed : undefined}
          onNewMap={newMap}
          onPrevious={previous && (() => goBackTo(previous))}
          onRated={(mark) => {
            if (!next) return;
            setRated({ recipe, mark });
            newMap();
          }}
          saved={rated && { seed: rated.recipe.seed, mark: rated.mark }}
          onUndo={() => {
            if (!rated) return;
            removeMapMark(recipeText(rated.recipe));
            setRated(undefined);
            goBackTo(rated.recipe);
          }}
        />
      )}
      <GeneratedMapForm
        recipe={recipe}
        onChange={(chosen, typed) => onChange({ recipe: chosen, typed })}
        open={open}
        onOpen={setOpen}
      >
        <Switch
          label="Next Map After Rating"
          checked={next}
          onChange={setNext}
        />
      </GeneratedMapForm>
    </>
  );

  // A map that fails its checks has no picture to stand beside.
  if (!board)
    return (
      // The container is the card's width, so a wide screen keeps its settings.
      <div className="@container">
        <div className="flex max-w-md flex-col gap-3">
          {!result && <LoadingState message="Drawing the map..." />}
          {beside}
        </div>
      </div>
    );
  return (
    // No wider than a map that fits the window's height, and its column.
    <div className={`max-md:max-w-none ${WIDEST[shapeOf(board)]}`}>
      <DeploymentZonePreview
        size={sizeOf(board)}
        preset={TerrainPreset.Clear}
        board={board}
        beside={beside}
        foldKey
        sandbox
        stale={drawing}
        // The site of the map drawn, not of the choice still being drawn.
        ground={previewGround(battlefield!.recipe.site)}
        note={
          battlefield!.recipe.site.airless
            ? 'The battle is fought in normal air.'
            : undefined
        }
      />
    </div>
  );
}
