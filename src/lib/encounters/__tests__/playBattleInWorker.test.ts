import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { deserialize, serialize } from 'node:v8';

import type { IAutomaticBattle } from '@/engine/createLiveBattleEngine';
import type { IGameSession } from '@/types/gameplay';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { playBattle } from '@/engine/createLiveBattleEngine';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import type { QuickResolveWorkerMessage } from '../quickResolve.worker';

import locust from '../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import { playBattleInWorker } from '../playRunsInWorker';

const design = JSON.parse(JSON.stringify(locust));
const sides = [
  ['player-1', GameSide.Player],
  ['opponent-1', GameSide.Opponent],
] as const;

function newBattle(): IAutomaticBattle {
  const [player, opponent] = sides.map(([id, side]) => ({
    ...adaptUnitFromData(design, { side }),
    id,
  }));
  return {
    engineConfig: {
      seed: 30,
      mapRadius: 5,
      turnLimit: 6,
      grid: createMinimalGrid(5),
    },
    playerUnits: [player!],
    opponentUnits: [opponent!],
    gameUnits: sides.map(([id, side]) => ({
      id,
      name: id,
      side,
      unitRef: id,
      pilotRef: 'default',
      gunnery: 4,
      piloting: 5,
    })),
    linkage: { encounterId: 'encounter-1', campaignId: null },
  };
}

/** Copies as postMessage does; jsdom has no structuredClone. */
const copy = <T>(value: T): T => deserialize(serialize(value)) as T;

/** A session without its random ids and the clock. */
function comparable(session: IGameSession | undefined): string {
  const ids = new Map<string, string>();
  return JSON.stringify(session)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}/g, (id) => {
      if (!ids.has(id)) ids.set(id, `id-${ids.size}`);
      return ids.get(id)!;
    })
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'now');
}

const scope = globalThis as unknown as Record<string, unknown>;
const names = ['Worker', 'postMessage', 'onmessage'] as const;
const originals = names.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);
const put = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });

/** Hands messages to the real worker file, loaded in this process. */
class RealWorker {
  static all: RealWorker[] = [];
  static refuse?: 'start' | 'battle';
  onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void;
  onmessageerror?: () => void;
  message?: QuickResolveWorkerMessage;
  terminated = false;
  error?: unknown;

  constructor() {
    if (RealWorker.refuse === 'start') throw new Error('SecurityError');
    RealWorker.all.push(this);
  }

  postMessage(message: QuickResolveWorkerMessage) {
    if (RealWorker.refuse === 'battle') throw new Error('DataCloneError');
    this.message = copy(message);
  }

  answer() {
    put('postMessage', (data: unknown) =>
      this.onmessage?.({ data: copy(data) }),
    );
    try {
      (scope.onmessage as (event: unknown) => void)({ data: this.message });
    } catch (error) {
      this.error = error;
      this.onerror?.();
    }
  }

  terminate() {
    this.terminated = true;
  }
}

beforeEach(async () => {
  RealWorker.all = [];
  RealWorker.refuse = undefined;
  put('Worker', RealWorker);
  await jest.isolateModulesAsync(async () => {
    await import('../quickResolve.worker');
  });
});

afterEach(() => {
  names.forEach((name, index) => {
    const original = originals[index];
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
});

const never = () => new AbortController().signal;

it('gives the very battle, log and end state the page would play', async () => {
  const pending = playBattleInWorker(newBattle(), never());
  RealWorker.all[0]!.answer();
  // Otherwise the page played it and this proves nothing.
  expect(RealWorker.all[0]!.error).toBeUndefined();
  const session = await pending;
  const onPage = playBattle(newBattle());

  expect(onPage.events.length).toBeGreaterThan(20);
  expect(onPage.events.at(-1)?.type).toBe('game_ended');
  expect(comparable(session)).toBe(comparable(onPage));
  expect(session?.id).not.toBe(onPage.id);
  expect(session?.config).toMatchObject({
    seed: 30,
    encounterId: 'encounter-1',
  });
  expect(RealWorker.all).toHaveLength(1);
  expect(RealWorker.all[0]!.terminated).toBe(true);
});

it.each(['start', 'battle', 'onerror', 'onmessageerror', 'no worker'] as const)(
  'plays the same battle on the page when the worker fails: %s',
  async (failure) => {
    if (failure === 'start' || failure === 'battle')
      RealWorker.refuse = failure;
    if (failure === 'no worker') Reflect.deleteProperty(globalThis, 'Worker');
    const pending = playBattleInWorker(newBattle(), never());
    if (failure === 'onerror' || failure === 'onmessageerror')
      RealWorker.all[0]![failure]?.();

    expect(comparable(await pending)).toBe(comparable(playBattle(newBattle())));
    expect(RealWorker.all.every((worker) => worker.terminated)).toBe(true);
  },
);

it('reports an engine error of the worker as the page does', async () => {
  const broken = { ...newBattle(), gameUnits: null } as unknown as ReturnType<
    typeof newBattle
  >;
  let onPage: unknown;
  try {
    playBattle(broken);
  } catch (error) {
    onPage = error;
  }
  const pending = playBattleInWorker(broken, never());
  RealWorker.all[0]!.answer();
  expect((RealWorker.all[0]!.error as Error).message).toBe(
    (onPage as Error).message,
  );
  await expect(pending).rejects.toThrow((onPage as Error).message);
});

it('gives up at once when the player leaves, without playing on the page', async () => {
  const controller = new AbortController();
  const pending = playBattleInWorker(newBattle(), controller.signal);
  controller.abort();
  RealWorker.all[0]!.answer();
  expect(await pending).toBeUndefined();
  expect(RealWorker.all[0]!.terminated).toBe(true);

  expect(
    await playBattleInWorker(newBattle(), controller.signal),
  ).toBeUndefined();
  expect(RealWorker.all).toHaveLength(1);
});
