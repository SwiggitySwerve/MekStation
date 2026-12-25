/**
 * Opens the worker that plays automatic battles. The engine stays out of this
 * file, so a page can start the worker without loading the engine itself.
 */

import type { QuickResolveWorkerMessage } from './quickResolve.worker';

interface IBattleWorker {
  readonly send: (message: QuickResolveWorkerMessage) => void;
  readonly ask: <T>(
    message: QuickResolveWorkerMessage,
  ) => Promise<T | undefined>;
  readonly close: () => void;
}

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
export function openWorker(signal?: AbortSignal): IBattleWorker {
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
