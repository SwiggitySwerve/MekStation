/** Makes the maps of a sheet off the page's thread, one message for each. */
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { type IMadeMap, makeMap } from './makeMap';

// The app compiles against the DOM types, which have no worker scope.
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<readonly IBattlefieldRecipe[]>) => void;
  postMessage: (answer: IMadeMap) => void;
};

scope.onmessage = ({ data: recipes }) => {
  for (const recipe of recipes) scope.postMessage(makeMap(recipe));
};
