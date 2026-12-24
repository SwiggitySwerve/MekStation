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

let batch: Exclude<QuickResolveWorkerMessage, number>;

scope.onmessage = ({ data }) => {
  if (typeof data === 'number')
    scope.postMessage(playRun(batch.battle, batch.baseSeed, data));
  else batch = data;
};
