/** Plays Quick Resolve battles off the page's thread, one per message. */
import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';

import { playRun } from '@/simulation/QuickResolveService';

/** The batch comes first; every later message is the index of a run. */
export type QuickResolveWorkerMessage =
  | { readonly battle: IQuickResolveBattleConfig; readonly baseSeed: number }
  | number;

// The app compiles against the DOM types, which have no worker scope.
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<QuickResolveWorkerMessage>) => void;
  postMessage: (outcome: IBatchOutcome) => void;
};

const COLLECT_AFTER_MS = 1000;
const COLLECT_BYTES = 100 * 1024 * 1024;

let batch: Exclude<QuickResolveWorkerMessage, number>;
let playedMs = 0;

/**
 * A battle leaves garbage behind that Chromium clears late: a worker grew by
 * 150 to 200 MB with 40 MB in use. Dropping one large buffer makes it clear
 * the garbage now. Nothing writes to the buffer, so it takes no real memory.
 * Collecting once per second of battles makes a batch a few percent slower.
 */
function collectGarbage(): void {
  playedMs = 0;
  try {
    void new ArrayBuffer(COLLECT_BYTES);
  } catch {
    // No room for the buffer: the browser is already short of memory.
  }
}

scope.onmessage = ({ data }) => {
  if (typeof data !== 'number') {
    batch = data;
    return;
  }
  const outcome = playRun(batch.battle, batch.baseSeed, data);
  scope.postMessage(outcome);
  playedMs += outcome.durationMs;
  if (playedMs > COLLECT_AFTER_MS) collectGarbage();
};
