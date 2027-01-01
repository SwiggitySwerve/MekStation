/** Makes the maps of a sheet off the page's thread, one message for each. */
import { type IMadeMap, type IMapBatchRequest, makeMap } from './makeMap';

// The app compiles against the DOM types, which have no worker scope.
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<IMapBatchRequest>) => void;
  postMessage: (answer: IMadeMap) => void;
};

scope.onmessage = ({ data: { site, radius, seeds, force } }) => {
  const make = (seed: number) => makeMap(site, radius, seed);
  const makeAll = (makeOne: typeof make) => {
    for (const seed of seeds) scope.postMessage(makeOne(seed));
  };
  if (!force) {
    makeAll(make);
    return;
  }
  // The engine, which the check needs, is loaded only then. Without it the maps
  // are made unchecked: the page hears nothing of a load that fails in here.
  void import('./sheetMap').then(
    ({ makeSheetMap }) =>
      makeAll((seed) => makeSheetMap(site, radius, seed, force)),
    () => makeAll(make),
  );
};
