/**
 * The joined games of this process. Left on `globalThis`, because each API
 * route may be a module graph of its own.
 */

import {
  APP_VERSION,
  catalogFingerprint,
  rulesFingerprint,
} from '@/constants/appVersion';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';

import type { DurableMatchStore } from '../../multiplayer/server/DurableMatchStore';

import { AwayGameBook } from './awayGameBook';
import { createAwayGames, type IAwayGames } from './awayGames';
import { saveKeptReplay } from './keptReplay';

const KEY = Symbol.for('mekstation.awayGames');
type Holder = { [KEY]?: IAwayGames };

/** Undefined when matches are kept in memory only, as under `next dev`. */
export function getAwayGames(): IAwayGames | undefined {
  const holder = globalThis as Holder;
  if (holder[KEY]) return holder[KEY];
  const store = getDefaultMatchStore() as Partial<DurableMatchStore>;
  if (!store.adoptMatchRecord || !store.getDatabase) return undefined;
  const durable = store as DurableMatchStore;
  const games = createAwayGames({
    store: durable,
    book: new AwayGameBook(durable.getDatabase()),
    build: {
      appVersion: APP_VERSION,
      rulesFingerprint: rulesFingerprint() ?? null,
      catalogFingerprint: catalogFingerprint() ?? null,
    },
    saveReplay: (matchId) => saveKeptReplay(durable, matchId),
  });
  holder[KEY] = games;
  return games;
}
