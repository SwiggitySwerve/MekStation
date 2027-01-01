/** Makes the maps of a sheet off the page's thread, one message for each. */
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import type { ISheetForce } from './sheetMap';

import { type IMadeMap, makeMap } from './makeMap';

/** What a sheet asks for. */
export interface IMapBatchRequest {
  readonly recipes: readonly IBattlefieldRecipe[];
  /** The units each map's start is checked with. */
  readonly force?: ISheetForce;
}

// The app compiles against the DOM types, which have no worker scope.
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<IMapBatchRequest>) => void;
  postMessage: (answer: IMadeMap) => void;
};

scope.onmessage = ({ data: { recipes, force } }) => {
  const makeAll = (makeOne: (recipe: IBattlefieldRecipe) => IMadeMap) => {
    for (const recipe of recipes) scope.postMessage(makeOne(recipe));
  };
  if (!force) {
    makeAll(makeMap);
    return;
  }
  // The engine, which the check needs, is loaded only then. Without it the maps
  // are made unchecked: the page hears nothing of a load that fails in here.
  void import('./sheetMap').then(
    ({ makeSheetMap }) => makeAll((recipe) => makeSheetMap(recipe, force)),
    () => makeAll(makeMap),
  );
};
