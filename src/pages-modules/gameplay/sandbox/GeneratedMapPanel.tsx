/**
 * The generated map of the sandbox setup: the form, the picture of the map as
 * the battle builds it, and the report under it.
 */
import React, { useEffect, useMemo, useState } from 'react';

import type {
  BattlefieldResult,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { LoadingState } from '@/components/ui';
import { TerrainPreset } from '@/types/encounter';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';

import { GeneratedMapForm } from './GeneratedMapForm';
import { MapReport } from './MapReport';

/** Long enough for "Waiting" to be painted before the map is made. */
const AT_ONCE_MS = 30;
/** A typed number is drawn when the typing pauses. */
const TYPING_MS = 300;

/** A new recipe and whether its number is still being typed. */
export interface IRecipeChoice {
  readonly recipe: IBattlefieldRecipe;
  readonly typed?: boolean;
}

/**
 * The map of the chosen recipe, made after the screen has drawn the choice, so
 * that the choice never waits for it. `result` is the last one made and may be
 * of an earlier recipe while `drawing`. Without a choice nothing is made.
 */
export function useBattlefield(choice: IRecipeChoice | undefined): {
  readonly result?: BattlefieldResult;
  readonly drawing: boolean;
} {
  const [made, setMade] = useState<{
    of: IBattlefieldRecipe;
    result: BattlefieldResult;
  }>();
  const recipe = choice?.recipe;
  const delay = choice?.typed ? TYPING_MS : AT_ONCE_MS;

  useEffect(() => {
    if (!recipe) return;
    const timer = setTimeout(
      () => setMade({ of: recipe, result: generateBattlefield(recipe) }),
      delay,
    );
    return () => clearTimeout(timer);
  }, [recipe, delay]);

  return { result: made?.result, drawing: !!recipe && made?.of !== recipe };
}

export function GeneratedMapPanel({
  recipe,
  result,
  onChange,
}: {
  readonly recipe: IBattlefieldRecipe;
  readonly result?: BattlefieldResult;
  readonly onChange: (choice: IRecipeChoice) => void;
}): React.ReactElement {
  const battlefield = result?.ok ? result.battlefield : undefined;
  const board = useMemo(
    () =>
      battlefield &&
      asImportedBoard(
        battlefield.hexes,
        battlefield.recipe.radius,
        'Generated Map',
      ),
    [battlefield],
  );
  return (
    <>
      <GeneratedMapForm
        recipe={recipe}
        onChange={(next, typed) => onChange({ recipe: next, typed })}
      >
        {!result && <LoadingState message="Drawing the map..." />}
        {board && (
          <div className="max-w-4xl">
            <DeploymentZonePreview
              radius={board.radius}
              preset={TerrainPreset.Clear}
              board={board}
              sandbox
            />
          </div>
        )}
      </GeneratedMapForm>
      {result && <MapReport result={result} />}
    </>
  );
}
