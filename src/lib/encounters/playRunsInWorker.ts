import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveRunRequest } from '@/simulation/QuickResolveService';

import { playRunsHere } from '@/simulation/QuickResolveService';

import type { QuickResolveWorkerMessage } from './quickResolve.worker';

/** Loads the engine for the next batch. */
let loading: Worker | undefined;

const newWorker = () =>
  new Worker(new URL('./quickResolve.worker.ts', import.meta.url));

/**
 * Starts loading the engine in a worker, which takes longer than a small
 * battle. The next batch uses that worker; the returned function drops it if
 * no batch did.
 */
export function loadWorkerEarly(): () => void {
  const drop = () => {
    loading?.terminate();
    loading = undefined;
  };
  drop();
  try {
    loading = newWorker();
    loading.onerror = drop;
  } catch {
    // The batch meets the same error and is played on the page.
  }
  return drop;
}

/**
 * Plays the runs of a batch in a Web Worker, so the page never waits for a
 * battle. One worker only: each one loads the whole engine and fills well over
 * 100 MB with played battles. Cancel stops at once and keeps the runs handed
 * over. When a worker cannot be used (an old browser, a security policy, a
 * script that does not load, a battle or an outcome that cannot be copied),
 * the remaining runs are played on the page.
 */
export async function* playRunsInWorker(
  request: IQuickResolveRunRequest,
): AsyncGenerator<IBatchOutcome> {
  const { battle, baseSeed, runs, signal } = request;
  let worker: Worker | undefined;
  let failed = false;
  let endWait: (outcome?: IBatchOutcome) => void = () => {};
  const onAbort = () => endWait();
  const giveUp = () => {
    failed = true;
    endWait();
  };
  const send = (message: QuickResolveWorkerMessage) =>
    worker?.postMessage(message);

  signal?.addEventListener('abort', onAbort);
  try {
    try {
      worker = loading ?? newWorker();
      loading = undefined;
      worker.onmessage = ({ data }: MessageEvent<IBatchOutcome>) =>
        endWait(data);
      worker.onerror = giveUp;
      worker.onmessageerror = giveUp;
      send({ battle, baseSeed });
    } catch {
      failed = true;
    }

    for (let run = 0; run < runs; run++) {
      let outcome: IBatchOutcome | undefined;
      if (!failed && !signal?.aborted)
        outcome = await new Promise((resolve) => {
          endWait = resolve;
          send(run);
        });
      if (signal?.aborted) return;
      if (!outcome) {
        worker?.terminate();
        yield* playRunsHere(request, run);
        return;
      }
      yield outcome;
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    worker?.terminate();
  }
}
