/**
 * Lets competing metadata writes land between a handler's read and its
 * compare-and-swap write, `updateMatchMetaIf`. The competing write goes through
 * `updateMatchMeta`, which is not wrapped.
 */

import type {
  IMatchMeta,
  IMatchMetaPatch,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

export interface IMetaRace {
  /** How many competing writes have landed. */
  readonly fired: () => number;
}

export function raceMetaWrites(
  store: IMatchStore,
  matchId: string,
  competing: (fresh: IMatchMeta) => IMatchMetaPatch,
  times = 1,
): IMetaRace {
  const write = store.updateMatchMetaIf.bind(store);
  let fired = 0;
  jest.spyOn(store, 'updateMatchMetaIf').mockImplementation(async (...args) => {
    if (fired < times) {
      fired += 1;
      const fresh = await store.getMatchMeta(matchId);
      await store.updateMatchMeta(matchId, competing(fresh));
    }
    return write(...args);
  });
  return { fired: () => fired };
}
