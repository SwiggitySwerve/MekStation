import { useEffect, useRef, useState } from 'react';

import {
  mintToken,
  type MultiplayerTokenState,
} from '@/lib/multiplayer/client/playerToken';
import {
  ensureNoPassword,
  useIdentitySelector,
  useIdentityStore,
  usePasswordRefresh,
} from '@/stores/useIdentityStore';

/**
 * Signs the player of this device in by itself whenever a page `wants` it and
 * the identity has no password; an identity that is missing is made first.
 * `onSignedIn` has to stay the same function between renders.
 */
export function useDeviceSignIn(
  wanted: boolean,
  onSignedIn: (auth: MultiplayerTokenState) => void,
  nameRevision = 0,
): {
  /** Whether the page has to ask for a password; null until that is known. */
  readonly asksPassword: boolean | null;
  /** Why it did not work; a button of the page tries again. */
  readonly problem: string | null;
} {
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  usePasswordRefresh();
  const locked = asksPassword === true;
  const wasLocked = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    // A focus check just confirmed the removal. Avoid reading the same identity twice.
    const refreshed =
      wasLocked.current && useIdentityStore.getState().hasIdentity;
    wasLocked.current = wanted && locked;
    if (!wanted || locked) return;
    let left = false;
    const signIn = async (): Promise<void> => {
      setProblem(null);
      if (!refreshed) await ensureNoPassword('');
      if (left) return;
      const auth = await mintToken();
      if (!left) onSignedIn(auth);
    };
    signIn().catch((error: Error) => {
      if (!left && !useIdentityStore.getState().asksPassword)
        setProblem(error.message);
    });
    return () => {
      left = true;
    };
  }, [wanted, locked, onSignedIn, nameRevision]);

  return { asksPassword, problem };
}
