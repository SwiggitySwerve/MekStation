/**
 * U22a clause (1): the match host registry and its boot-recovery flag
 * live in ONE globalThis slot, so Next's API module graph (the rewind
 * commit route) and the socket runtime's tsx graph (server.js) see the
 * same live hosts, and boot recovery runs once per process.
 *
 * jest.isolateModules stands in for the second module graph, the way
 * getDefaultMatchStore.test.ts pins the match store's slot.
 */

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { _resetMatchHostRegistry } from '../MatchHostRegistry';
import { loadRegistryModuleInNewGraph } from './MatchHostRegistry.load.test-helpers';

describe('MatchHostRegistry process slot', () => {
  let listActiveMatches: jest.Mock;

  beforeEach(() => {
    // A recoverable store stub: boot recovery enumerates the store
    // through listActiveMatches and finds nothing, so each call counts
    // one recovery sweep in this process.
    listActiveMatches = jest.fn(async () => []);
    _setDefaultMatchStoreForTests({
      listActiveMatches,
    } as unknown as IMatchStore);
  });

  afterEach(() => {
    // Any copy clears the shared slot, so this needs no graph of its own.
    _resetMatchHostRegistry();
    _resetDefaultMatchStore();
  });

  it('boot recovery sweeps once per process, whichever graph asks', async () => {
    await loadRegistryModuleInNewGraph().bootstrapMultiplayerServer();
    await loadRegistryModuleInNewGraph().bootstrapMultiplayerServer();

    expect(listActiveMatches).toHaveBeenCalledTimes(1);
  });

  it('_resetMatchHostRegistry clears the shared slot for every graph', async () => {
    const graph = loadRegistryModuleInNewGraph();
    const before = graph.getMatchHostRegistry();
    await graph.bootstrapMultiplayerServer();

    loadRegistryModuleInNewGraph()._resetMatchHostRegistry();

    expect(graph.getMatchHostRegistry()).not.toBe(before);
    await graph.bootstrapMultiplayerServer();
    expect(listActiveMatches).toHaveBeenCalledTimes(2);
  });
});
