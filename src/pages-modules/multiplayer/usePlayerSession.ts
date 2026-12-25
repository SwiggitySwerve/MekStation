import { useCallback, useEffect, useState } from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';

/** The pages that share one sign-in: Multiplayer, Choose Units, a lobby and watching. */
const PAGES = /^\/multiplayer(\/create|\/(spectate|lobby)\/[^/]+)?$/;

let signedIn: MultiplayerTokenState | null = null;

/**
 * The signed-in player. The token stays in memory only: a reload, the end of
 * its time and any other page forget it.
 */
export function usePlayerSession(): readonly [
  MultiplayerTokenState | null,
  (session: MultiplayerTokenState | null) => void,
] {
  const [session, setSession] = useState(() => {
    if (signedIn && Date.parse(signedIn.token.expiresAt) <= Date.now())
      signedIn = null;
    return signedIn;
  });
  useEffect(
    () => () => {
      // The address is already the next page's when this one goes away.
      if (!PAGES.test(window.location.pathname)) signedIn = null;
    },
    [],
  );
  const remember = useCallback((next: MultiplayerTokenState | null) => {
    signedIn = next;
    setSession(next);
  }, []);
  return [session, remember];
}
