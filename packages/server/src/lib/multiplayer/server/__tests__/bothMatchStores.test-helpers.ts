/**
 * Both match stores, for suites that run the same cases on each. Not a test file.
 */

import type Database from 'better-sqlite3';

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';

export interface IBuiltMatchStore {
  readonly store: IMatchStore;
  /** The SQLite file behind the store; null for the in-memory one. */
  readonly db: Database.Database | null;
  readonly close: () => void;
}

export const bothMatchStores: ReadonlyArray<
  readonly [string, () => IBuiltMatchStore]
> = [
  [
    'InMemoryMatchStore',
    () => ({
      store: new InMemoryMatchStore({ quiet: true }),
      db: null,
      close: () => undefined,
    }),
  ],
  [
    'DurableMatchStore',
    () => {
      const durable = new DurableMatchStore({ path: ':memory:' });
      return {
        store: durable,
        db: durable.getDatabase(),
        close: () => durable.close(),
      };
    },
  ],
];
