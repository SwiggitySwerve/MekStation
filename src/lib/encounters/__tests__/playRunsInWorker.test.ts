import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { IBatchOutcome } from '@/simulation/batchOutcome';
import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  playRun,
  QuickResolveSystemicFailure,
  runBatch,
} from '@/simulation/QuickResolveService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import type { QuickResolveWorkerMessage } from '../quickResolve.worker';

import locust from '../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import { loadWorkerEarly } from '../battleWorker';
import { playRunsInWorker } from '../playRunsInWorker';

const design = JSON.parse(JSON.stringify(locust));
const sides = [
  ['player-1', GameSide.Player],
  ['opponent-1', GameSide.Opponent],
] as const;
const [player, opponent] = sides.map(([id, side]) => ({
  ...adaptUnitFromData(design, { side }),
  id,
}));
const battle: IQuickResolveBattleConfig = {
  playerUnits: [player],
  opponentUnits: [opponent],
  gameUnits: sides.map(([id, side]) => ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: 'default',
    gunnery: 4,
    piloting: 5,
  })),
  engineConfig: { mapRadius: 5, turnLimit: 4 },
};
const batch = { runs: 12, baseSeed: 30 };

/** Stands in for the browser's worker; the test says when each run ends. */
class TestWorker {
  static all: TestWorker[] = [];
  static play = playRun;
  static refuse?: 'start' | 'battle';
  onmessage?: (event: { data: IBatchOutcome }) => void;
  onerror?: () => void;
  onmessageerror?: () => void;
  run?: number;
  terminated = false;
  private batch!: Extract<QuickResolveWorkerMessage, { baseSeed: number }>;

  constructor() {
    if (TestWorker.refuse === 'start') throw new Error('SecurityError');
    TestWorker.all.push(this);
  }

  postMessage(message: QuickResolveWorkerMessage) {
    if (TestWorker.refuse === 'battle') throw new Error('DataCloneError');
    if (typeof message === 'number') this.run = message;
    // The real postMessage copies what it is given.
    else this.batch = JSON.parse(JSON.stringify(message));
  }

  finish() {
    const run = this.run!;
    this.run = undefined;
    this.onmessage?.({
      data: TestWorker.play(this.batch.battle, this.batch.baseSeed, run),
    });
  }

  terminate() {
    this.terminated = true;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function finishRuns(count: number) {
  for (let left = count; left > 0; left--) {
    TestWorker.all[0].finish();
    await settle();
  }
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');

beforeEach(() => {
  TestWorker.all = [];
  TestWorker.play = playRun;
  TestWorker.refuse = undefined;
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: TestWorker,
  });
});

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'Worker', original);
  else Reflect.deleteProperty(globalThis, 'Worker');
});

describe('playRunsInWorker', () => {
  it('gives the result and progress of the page from one worker', async () => {
    const progress: number[] = [];
    const pending = runBatch(battle, {
      ...batch,
      playRuns: playRunsInWorker,
      onProgress: ({ runsCompleted }) => progress.push(runsCompleted),
    });
    await finishRuns(batch.runs);
    expect(TestWorker.all).toHaveLength(1);
    expect(await pending).toEqual(await runBatch(battle, batch));
    expect(progress).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(TestWorker.all.every((worker) => worker.terminated)).toBe(true);
  });

  it('stops at once on Cancel and keeps the runs it reported', async () => {
    const controller = new AbortController();
    let reported = 0;
    const pending = runBatch(battle, {
      ...batch,
      playRuns: playRunsInWorker,
      signal: controller.signal,
      onProgress: ({ runsCompleted }) => (reported = runsCompleted),
    });
    await finishRuns(2);
    controller.abort();
    const result = await pending;
    expect(reported).toBe(2);
    expect(result).toEqual(await runBatch(battle, { ...batch, runs: 2 }));
    expect(TestWorker.all.every((worker) => worker.terminated)).toBe(true);
  });

  it.each(['onerror', 'onmessageerror'] as const)(
    'plays the remaining runs on the page after %s',
    async (event) => {
      const pending = runBatch(battle, {
        ...batch,
        playRuns: playRunsInWorker,
      });
      await finishRuns(1);
      TestWorker.all[0][event]?.();
      expect(await pending).toEqual(await runBatch(battle, batch));
      expect(TestWorker.all.every((worker) => worker.terminated)).toBe(true);
    },
  );

  it.each(['start', 'battle'] as const)(
    'plays on the page when the browser refuses the %s',
    async (refuse) => {
      TestWorker.refuse = refuse;
      expect(
        await runBatch(battle, { ...batch, playRuns: playRunsInWorker }),
      ).toEqual(await runBatch(battle, batch));
      expect(TestWorker.all.every((worker) => worker.terminated)).toBe(true);
    },
  );

  it('plays on the page where there are no workers', async () => {
    Reflect.deleteProperty(globalThis, 'Worker');
    expect(
      await runBatch(battle, { ...batch, playRuns: playRunsInWorker }),
    ).toEqual(await runBatch(battle, batch));
  });

  it('uses the worker that loaded early, once', async () => {
    const drop = loadWorkerEarly();
    const [early] = TestWorker.all;
    for (const workers of [1, 2]) {
      const pending = runBatch(battle, {
        ...batch,
        runs: 1,
        playRuns: playRunsInWorker,
      });
      TestWorker.all.at(-1)!.finish();
      await pending;
      expect(TestWorker.all).toHaveLength(workers);
    }
    expect(early.terminated).toBe(true);
    drop();
  });

  it('drops an early worker that no batch used or that did not load', () => {
    loadWorkerEarly()();
    expect(TestWorker.all[0].terminated).toBe(true);

    const drop = loadWorkerEarly();
    TestWorker.all[1].onerror?.();
    expect(TestWorker.all[1].terminated).toBe(true);
    drop();

    TestWorker.refuse = 'start';
    expect(loadWorkerEarly).not.toThrow();
  });

  it('fails a batch of broken battles after the same ten runs', async () => {
    TestWorker.play = (_, baseSeed, runIndex) => ({
      runIndex,
      seed: baseSeed + runIndex,
      durationMs: 0,
      error: 'Boom',
    });
    const failure = runBatch(battle, {
      ...batch,
      playRuns: playRunsInWorker,
    }).catch((error: unknown) => error);
    await finishRuns(10);
    const error = await failure;
    expect(error).toBeInstanceOf(QuickResolveSystemicFailure);
    const { partialOutcomes } = error as QuickResolveSystemicFailure;
    expect(partialOutcomes.map((outcome) => outcome.runIndex)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    expect(TestWorker.all.every((worker) => worker.terminated)).toBe(true);
  });
});
