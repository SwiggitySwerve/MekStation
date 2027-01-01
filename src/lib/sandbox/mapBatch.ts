/**
 * Makes many maps one after the other, in a worker. Where a worker cannot be
 * used, the page makes them and takes a turn between two.
 */
import { type IMadeMap, type IMapBatchRequest, makeMap } from './makeMap';

/**
 * Hands `onMap` the map of each seed, in their order. The returned function
 * ends the work: nothing is told after it.
 */
export function makeMaps(
  request: IMapBatchRequest,
  onMap: (map: IMadeMap) => void,
): () => void {
  const { seeds, ...of } = request;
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
  /** The seeds that are still to be made, here. */
  const onPage = () => {
    end();
    const next = () => {
      if (stopped || told >= seeds.length) return;
      tell(makeMap({ ...of, seed: seeds[told]! }));
      timer = setTimeout(next, 0);
    };
    timer = setTimeout(next, 0);
  };

  try {
    worker = new Worker(new URL('./mapBatch.worker.ts', import.meta.url));
    worker.onmessage = ({ data }: MessageEvent<IMadeMap>) => {
      if (stopped) return;
      tell(data);
      if (told >= seeds.length) end();
    };
    worker.onerror = onPage;
    worker.onmessageerror = onPage;
    worker.postMessage(request);
  } catch {
    onPage();
  }

  return () => {
    stopped = true;
    clearTimeout(timer);
    end();
  };
}
