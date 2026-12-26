import { useEffect, useState } from 'react';

import {
  mintToken,
  type MultiplayerTokenState,
} from '@/lib/multiplayer/client/playerToken';
import {
  ensureNoPassword,
  useIdentitySelector,
  useIdentityStore,
} from '@/stores/useIdentityStore';

/**
 * Signs the player of this device in by itself whenever a page `wants` it and
 * the identity has no password; an identity that is missing is made first.
 * `onSignedIn` has to stay the same function between renders.
 */
export function useDeviceSignIn(
  wanted: boolean,
  onSignedIn: (auth: MultiplayerTokenState) => void,
): {
  /** Whether the page has to ask for a password; null until that is known. */
  readonly asksPassword: boolean | null;
  /** Why it did not work; a button of the page tries again. */
  readonly problem: string | null;
} {
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!wanted) return;
    let left = false;
    const signIn = async (): Promise<void> => {
      setProblem(null);
      await ensureNoPassword('');
      const auth = await mintToken();
      if (!left) onSignedIn(auth);
    };
    signIn().catch((error: Error) => {
      // The page asks for the password then.
      if (!left && !useIdentityStore.getState().asksPassword)
        setProblem(error.message);
    });
    return () => {
      left = true;
    };
  }, [wanted, onSignedIn]);

  return { asksPassword, problem };
}
