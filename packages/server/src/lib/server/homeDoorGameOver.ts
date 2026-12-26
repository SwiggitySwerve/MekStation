/** Tells the home door when the game it is open for has been over a while. */

import { HOME_DOOR_LINGER_MINUTES } from '@/lib/multiplayer/homeDoorStatus';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';

const LOOK_MS = 30_000;
const LINGER_MS = HOME_DOOR_LINGER_MINUTES * 60_000;

async function isOver(matchId: string): Promise<boolean> {
  try {
    const { status } = await getDefaultMatchStore().getMatchMeta(matchId);
    return status === 'completed';
  } catch (error) {
    // A store that cannot answer now says nothing about the game.
    return isMatchNotFound(error);
  }
}

/** Calls `onOver` once; returns what stops watching. */
export function watchGameOver(matchId: string, onOver: () => void): () => void {
  let overSince: number | undefined;
  const timer = setInterval(() => {
    void isOver(matchId).then((over) => {
      if (!over) overSince = undefined;
      else overSince ??= Date.now();
      if (overSince === undefined || Date.now() - overSince < LINGER_MS) return;
      clearInterval(timer);
      onOver();
    });
  }, LOOK_MS);
  // An open door does not keep a stopping server alive.
  timer.unref();
  return () => clearInterval(timer);
}
