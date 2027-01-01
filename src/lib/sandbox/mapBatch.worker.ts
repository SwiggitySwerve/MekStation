/** Makes the maps of a sheet off the page's thread, one message for each. */
import { type IMadeMap, type IMapBatchRequest, makeMap } from './makeMap';

// The app compiles against the DOM types, which have no worker scope.
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<IMapBatchRequest>) => void;
  postMessage: (answer: IMadeMap) => void;
};

scope.onmessage = ({ data: { site, radius, seeds, force } }) => {
  const make = (seed: number) => makeMap(site, radius, seed);
  if (!force) {
    for (const seed of seeds) scope.postMessage(make(seed));
    return;
  }
  // The engine, which the check needs, is loaded only then.
  void import('./sheetMap').then(({ makeSheetMap }) => {
    for (const seed of seeds)
      scope.postMessage(makeSheetMap(site, radius, seed, force));
  });
};
