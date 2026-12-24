import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveRunRequest } from '@/simulation/QuickResolveService';

import { playRunsHere } from '@/simulation/QuickResolveService';

import type { QuickResolveWorkerMessage } from './quickResolve.worker';

/** Each worker loads the whole battle engine, so more cost memory. */
const MAX_WORKERS = 4;

/**
 * Plays the runs of a batch in Web Workers, so the page never waits for a
 * battle, and hands the outcomes over in run order. Cancel stops at once and
 * keeps the runs handed over. When workers cannot be used (an old browser, a
 * security policy, a script that does not load, a battle or an outcome that
 * cannot be copied), the remaining runs are played on the page.
 */
export async function* playRunsInWorkers(
  request: IQuickResolveRunRequest,
): AsyncGenerator<IBatchOutcome> {
  const { battle, baseSeed, runs, signal } = request;
  const workers: Worker[] = [];
  const finished = new Map<number, IBatchOutcome>();
  let nextRun = 0;
  let failed = typeof Worker === 'undefined';
  let wake = () => {};
  const onAbort = () => wake();
  const giveUp = () => {
    failed = true;
    wake();
  };

  const send = (worker: Worker, message: QuickResolveWorkerMessage) =>
    worker.postMessage(message);
  const dealRun = (worker: Worker) => {
    if (nextRun < runs) send(worker, nextRun++);
  };
  const startWorker = () => {
    const worker = new Worker(
      new URL('./quickResolve.worker.ts', import.meta.url),
    );
    workers.push(worker);
    worker.onmessage = ({ data }: MessageEvent<IBatchOutcome>) => {
      finished.set(data.runIndex, data);
      dealRun(worker);
      wake();
    };
    worker.onerror = giveUp;
    worker.onmessageerror = giveUp;
    send(worker, { battle, baseSeed });
    dealRun(worker);
  };
  const stopWorkers = () => workers.forEach((worker) => worker.terminate());

  signal?.addEventListener('abort', onAbort);
  try {
    // One core stays free for the page.
    const cores = (navigator.hardwareConcurrency || 2) - 1;
    const count = Math.min(runs, MAX_WORKERS, Math.max(1, cores));
    try {
      while (!failed && workers.length < count) startWorker();
    } catch {
      giveUp();
    }

    for (let run = 0; run < runs; run++) {
      while (!finished.has(run) && !failed && !signal?.aborted)
        await new Promise<void>((resolve) => (wake = resolve));
      if (signal?.aborted) return;
      const outcome = finished.get(run);
      if (!outcome) {
        stopWorkers();
        yield* playRunsHere(request, run);
        return;
      }
      finished.delete(run);
      yield outcome;
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    stopWorkers();
  }
}
