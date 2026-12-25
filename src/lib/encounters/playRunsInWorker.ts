import type { IAutomaticBattle } from '@/engine/createLiveBattleEngine';
import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveRunRequest } from '@/simulation/QuickResolveService';
import type { IGameSession } from '@/types/gameplay';

import { playBattle } from '@/engine/createLiveBattleEngine';
import { playRunsHere } from '@/simulation/QuickResolveService';

import { openWorker } from './battleWorker';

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
