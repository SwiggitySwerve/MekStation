import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { DurableMatchStore } from './DurableMatchStore';
import { InMemoryMatchStore } from './InMemoryMatchStore';
import { shouldUseDurableStore } from './matchDatabaseFile';

const MATCH_STORE_SINGLETON_KEY = Symbol.for(
  'mekstation.multiplayer.matchStore',
);

type GlobalMatchStoreRegistry = typeof globalThis & {
  [MATCH_STORE_SINGLETON_KEY]?: IMatchStore;
};

function getGlobalMatchStoreRegistry(): GlobalMatchStoreRegistry {
  return globalThis as GlobalMatchStoreRegistry;
}

/**
 * Open the main database of the calling copy of the server modules, when
 * matches are kept on disk. Next's API graph and the socket runtime each have
 * their own `SQLiteService`, and code that finds it closed reads "no data": a
 * battle would refuse every command. So whoever takes a shared store or
 * registry opens its own first. Once open, this does nothing.
 */
export function openDatabaseOfDurableMatches(): void {
  if (shouldUseDurableStore()) getSQLiteService().initialize();
}

/**
 * The process's one `IMatchStore`, shared by the REST routes, the socket upgrade
 * and `MatchHostRegistry`: durable (SQLite) in production, in memory in
 * development and test or with `MULTIPLAYER_STORE=memory`. Tests install
 * another with `_setDefaultMatchStoreForTests`.
 */
export function getDefaultMatchStore(): IMatchStore {
  openDatabaseOfDurableMatches();
  const registry = getGlobalMatchStoreRegistry();
  let store = registry[MATCH_STORE_SINGLETON_KEY];
  if (!store) {
    if (shouldUseDurableStore()) {
      const durable = new DurableMatchStore();
      process.once('exit', durable.close);
      store = durable;
    } else {
      store = new InMemoryMatchStore();
    }
    registry[MATCH_STORE_SINGLETON_KEY] = store;
  }
  return store;
}

/**
 * Test-only: install a specific store as the process singleton so an
 * integration test can drive the production wiring against a known
 * backend (e.g. an in-memory `DurableMatchStore` at `:memory:`).
 */
export function _setDefaultMatchStoreForTests(store: IMatchStore): void {
  getGlobalMatchStoreRegistry()[MATCH_STORE_SINGLETON_KEY] = store;
}

/** Test-only: reset the singleton so suites don't bleed into each other. */
export function _resetDefaultMatchStore(): void {
  delete getGlobalMatchStoreRegistry()[MATCH_STORE_SINGLETON_KEY];
}
