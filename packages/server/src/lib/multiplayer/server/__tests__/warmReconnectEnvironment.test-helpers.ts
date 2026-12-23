/**
 * Shared test environment for the warm-reconnect, generation-recovery
 * and loopback combat-reconnect suites. Not a test file.
 *
 * Importing this module installs fake IndexedDB and, where the runtime
 * lacks it, a V8-backed `structuredClone`. `installWarmReconnectEnvironment`
 * gives every test a fresh IndexedDB factory and closes the match log
 * after flushing its pending writes. `installWarmReconnectTimers` fakes
 * only the timers the client's reconnect delay needs, so promises,
 * `setImmediate` and real sockets keep running. `endWarmReconnectCase`
 * restores real timers and the journal authority default, then closes and
 * deletes the case's files. `untilHostIdle` waits for the host's own
 * serialized command queue instead of counting microtask turns.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { setImmediate as drainMicrotasks } from 'node:timers/promises';
import { deserialize, serialize } from 'node:v8';

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  flushMatchLogWrites,
  matchLogStorage,
} from '@/lib/p2p/matchLogStorage';

import type { ServerMatchHost } from '../ServerMatchHost';
import type { IWarmReconnectFiles } from './warmReconnectStorage.test-helpers';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    writable: true,
    configurable: true,
  });
}

/** Fresh IndexedDB per test; flush and close the match log after it. */
export function installWarmReconnectEnvironment(): void {
  beforeEach(() => {
    matchLogStorage.close();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: new IDBFactory(),
      writable: true,
      configurable: true,
    });
  });

  afterEach(async () => {
    await flushMatchLogWrites();
    matchLogStorage.close();
  });
}

/** Fake timers for the client's reconnect delay; promises stay real. */
export function installWarmReconnectTimers(): void {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'performance'],
  });
}

/**
 * Case teardown after the case has closed its own sockets: real timers,
 * the process-default journal authority, then the files closed and
 * deleted.
 */
export async function endWarmReconnectCase(
  files: IWarmReconnectFiles,
): Promise<void> {
  jest.useRealTimers();
  _setCombatJournalAuthorityModeForTests(null);
  await files.remove();
}

/** Upper bound on queue links awaited before `untilHostIdle` gives up. */
const IDLE_LINK_LIMIT = 1000;

/**
 * Resolve once the host's serialized command queue has no work left,
 * including commands queued by the work it waited for (a detached last
 * socket queues its drop handling there), and every microtask that work
 * left behind has run. Reads the private queue tail: a rename fails
 * loudly here rather than silently skipping the wait. `setImmediate`
 * must stay real (see `installWarmReconnectTimers`).
 */
export async function untilHostIdle(host: ServerMatchHost): Promise<void> {
  const tailOf = (): PromiseLike<unknown> => {
    const tail: unknown = Reflect.get(host, 'intentChain');
    if (
      typeof tail !== 'object' ||
      tail === null ||
      typeof Reflect.get(tail, 'then') !== 'function'
    )
      throw new Error('ServerMatchHost has no intentChain command queue');
    return tail as PromiseLike<unknown>;
  };
  for (let link = 0; link < IDLE_LINK_LIMIT; link++) {
    const tail = tailOf();
    await tail;
    await drainMicrotasks();
    if (tailOf() === tail) return;
  }
  throw new Error(
    `ServerMatchHost command queue still busy after ${IDLE_LINK_LIMIT} links`,
  );
}
