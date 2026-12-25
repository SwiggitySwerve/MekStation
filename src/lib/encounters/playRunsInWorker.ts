import type { IAutomaticBattle } from '@/engine/createLiveBattleEngine';
import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveRunRequest } from '@/simulation/QuickResolveService';
import type { IGameSession } from '@/types/gameplay';

import { playBattle } from '@/engine/createLiveBattleEngine';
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
 * Talks to one worker. `ask` gives nothing once the signal is aborted or the
 * worker cannot be used: an old browser, a security policy, a script that does
 * not load, a battle or an answer that cannot be copied, an engine error.
 */
function openWorker(signal?: AbortSignal) {
  let worker: Worker | undefined;
  let failed = false;
  let endWait: (answer?: unknown) => void = () => {};
  const onAbort = () => endWait();
  const giveUp = () => {
    failed = true;
    endWait();
  };
  const send = (message: QuickResolveWorkerMessage) => {
    try {
      worker?.postMessage(message);
    } catch {
      giveUp();
    }
  };

  signal?.addEventListener('abort', onAbort);
  try {
    worker = loading ?? newWorker();
    loading = undefined;
    worker.onmessage = ({ data }: MessageEvent<unknown>) => endWait(data);
    worker.onerror = giveUp;
    worker.onmessageerror = giveUp;
  } catch {
    failed = true;
  }

  return {
    send,
    ask: async <T>(message: QuickResolveWorkerMessage) =>
      failed || signal?.aborted
        ? undefined
        : new Promise<T | undefined>((resolve) => {
            endWait = resolve as typeof endWait;
            send(message);
          }),
    close: () => {
      signal?.removeEventListener('abort', onAbort);
      worker?.terminate();
    },
  };
}

/**
 * Plays the runs of a batch in a Web Worker, so the page never waits for a
 * battle. One worker only: each one loads the whole engine and fills well over
 * 100 MB with played battles. Cancel stops at once and keeps the runs handed
 * over. When the worker cannot be used, the remaining runs are played on the
 * page.
 */
export async function* playRunsInWorker(
  request: IQuickResolveRunRequest,
): AsyncGenerator<IBatchOutcome> {
  const { battle, baseSeed, runs, signal } = request;
  const worker = openWorker(signal);
  try {
    worker.send({ battle, baseSeed });
    for (let run = 0; run < runs; run++) {
      const outcome = await worker.ask<IBatchOutcome>(run);
      if (signal?.aborted) return;
      if (!outcome) {
        worker.close();
        yield* playRunsHere(request, run);
        return;
      }
      yield outcome;
    }
  } finally {
    worker.close();
  }
}

/**
 * Plays one whole battle in the same kind of worker and gives its session, or
 * nothing once the signal is aborted. When the worker cannot be used, the
 * battle is played on the page, which also reports an engine error.
 */
export async function playBattleInWorker(
  battle: IAutomaticBattle,
  signal: AbortSignal,
): Promise<IGameSession | undefined> {
  if (signal.aborted) return undefined;
  const worker = openWorker(signal);
  let session: IGameSession | undefined;
  try {
    session = await worker.ask<IGameSession>({ automatic: battle });
  } finally {
    worker.close();
  }
  if (signal.aborted) return undefined;
  return session ?? playBattle(battle);
}
