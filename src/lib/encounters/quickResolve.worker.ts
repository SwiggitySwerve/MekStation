/** Plays automatic battles off the page's thread, one per message. */
import type { IAutomaticBattle } from '@/engine/createLiveBattleEngine';
import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';
import type { IGameSession } from '@/types/gameplay';

import { playBattle } from '@/engine/createLiveBattleEngine';
import { playRun } from '@/simulation/QuickResolveService';

interface IBatchMessage {
  readonly battle: IQuickResolveBattleConfig;
  readonly baseSeed: number;
}

/**
 * One whole battle, answered with its session. Or a batch: its battle first,
 * then the index of each run, answered with that run's outcome.
 */
export type QuickResolveWorkerMessage =
  | { readonly automatic: IAutomaticBattle }
  | IBatchMessage
  | number;

// The app compiles against the DOM types, which have no worker scope.
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<QuickResolveWorkerMessage>) => void;
  postMessage: (answer: IBatchOutcome | IGameSession) => void;
};

const COLLECT_AFTER_UNITS = 8;
const COLLECT_BYTES = 100 * 1024 * 1024;

let batch: IBatchMessage;
let unitsPlayed = 0;

/**
 * A battle leaves garbage behind that Chromium clears late: a worker grew by
 * 150 to 200 MB with 40 MB in use. Dropping one large buffer makes it clear
 * the garbage now. Nothing writes to the buffer, so it takes no real memory.
 * Small battles leave little, so several of them share one collection.
 */
function collectGarbage(): void {
  unitsPlayed = 0;
  try {
    void new ArrayBuffer(COLLECT_BYTES);
  } catch {
    // No room for the buffer: the browser is already short of memory.
  }
}

scope.onmessage = ({ data }) => {
  if (typeof data !== 'number') {
    if ('automatic' in data) scope.postMessage(playBattle(data.automatic));
    else batch = data;
    return;
  }
  scope.postMessage(playRun(batch.battle, batch.baseSeed, data));
  unitsPlayed += batch.battle.gameUnits.length;
  if (unitsPlayed >= COLLECT_AFTER_UNITS) collectGarbage();
};
