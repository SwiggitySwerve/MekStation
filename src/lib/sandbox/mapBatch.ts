/**
 * Makes many maps one after the other, in a worker. Where a worker cannot be
 * used, the page makes them and takes a turn between two.
 */
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';

import { type IMadeMap, makeMap } from './makeMap';

/**
 * Hands `onMap` the map of each recipe, in their order. The returned function
 * ends the work: nothing is told after it.
 */
export function makeMaps(
  recipes: readonly IBattlefieldRecipe[],
  onMap: (map: IMadeMap) => void,
): () => void {
  let stopped = false;
  let told = 0;
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tell = (map: IMadeMap) => {
    told += 1;
    onMap(map);
  };
  const end = () => {
    worker?.terminate();
    worker = undefined;
  };
  /** The maps that are still to be made, here. */
  const onPage = () => {
    end();
    const next = () => {
      if (stopped || told >= recipes.length) return;
      tell(makeMap(recipes[told]!));
      timer = setTimeout(next, 0);
    };
    timer = setTimeout(next, 0);
  };

  try {
    worker = new Worker(new URL('./mapBatch.worker.ts', import.meta.url));
    worker.onmessage = ({ data }: MessageEvent<IMadeMap>) => {
      if (stopped) return;
      tell(data);
      if (told >= recipes.length) end();
    };
    worker.onerror = onPage;
    worker.onmessageerror = onPage;
    worker.postMessage(recipes);
  } catch {
    onPage();
  }

  return () => {
    stopped = true;
    clearTimeout(timer);
    end();
  };
}
