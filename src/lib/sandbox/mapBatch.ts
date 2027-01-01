/**
 * Makes many maps one after the other, in a worker. Where a worker cannot be
 * used, the page makes them and takes a turn between two.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

import type { ISheetForce } from './sheetMap';

import { type IMadeMap, makeMap } from './makeMap';

/**
 * Hands `onMap` the map of each seed, in their order. With the units of both
 * sides in `forces`, each map's start is checked with them. The returned
 * function ends the work: nothing is told after it.
 */
export function makeMaps(
  site: ISiteProfile,
  radius: BattlefieldRadius,
  seeds: readonly number[],
  onMap: (map: IMadeMap) => void,
  forces?: Pick<ISandboxSetup, 'player' | 'opponent'>,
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
  const begin = (
    force: ISheetForce | undefined,
    make: (seed: number) => IMadeMap,
  ) => {
    /** The seeds that are still to be made, here. */
    const onPage = () => {
      end();
      const next = () => {
        if (stopped || told >= seeds.length) return;
        tell(make(seeds[told]!));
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
      worker.postMessage({ site, radius, seeds, force });
    } catch {
      onPage();
    }
  };

  const unchecked = () =>
    begin(undefined, (seed) => makeMap(site, radius, seed));
  if (!forces) unchecked();
  else
    void import('./sheetMap')
      .then(async ({ loadSheetForce, makeSheetMap }) => {
        const force = await loadSheetForce(forces);
        if (!stopped)
          begin(force, (seed) => makeSheetMap(site, radius, seed, force));
      })
      // Without the engine the maps are still made.
      .catch(() => {
        if (!stopped) unchecked();
      });

  return () => {
    stopped = true;
    clearTimeout(timer);
    end();
  };
}
