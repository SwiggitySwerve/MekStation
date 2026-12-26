/**
 * The identity of this device: the name and the signing key others know its
 * player by. It is made by itself when it is first needed. A password on it is
 * the player's own choice, and only then is one ever asked for.
 */

import { useEffect } from 'react';
import { create } from 'zustand';

import type { IPublicIdentity } from '@/types/vault';

import { PASSWORD_NEEDED } from '@/services/vault/passwordNeeded';
import { isAtHomeDoor } from '@/utils/browserPage';
import { loadJson, readJson, requestOk, sendRequest } from '@/utils/loadJson';

const IDENTITY_URL = '/api/vault/identity';

interface IdentityState {
  /** Whether identity system has been checked */
  initialized: boolean;

  /** Whether an identity exists (may be locked) */
  hasIdentity: boolean;

  /** Public identity (available when identity exists) */
  publicIdentity: IPublicIdentity | null;

  /** The name the identity gets when it is made; there is none yet. */
  suggestedName: string | null;

  /** Whether the identity has a password; null until the server said so. */
  asksPassword: boolean | null;

  /** One is asked for, but nobody set it yet: see `passwordNeeded.ts`. */
  lacksPassword: boolean;

  /** Its password was typed here, or it has none. */
  isUnlocked: boolean;

  /** Loading state */
  loading: boolean;

  /** Error message */
  error: string | null;
}

/** Every request answers whether it worked; `error` says why it did not. */
interface IdentityActions {
  /** Check if identity exists and load public info */
  checkIdentity: () => Promise<boolean>;

  /** Check it, and make it when this device has none. */
  ensureIdentity: () => Promise<boolean>;

  /** Give it another name, or make it with this one. */
  rename: (displayName: string) => Promise<boolean>;

  /** Set, change or (without a new one) take off the password. */
  changePassword: (passwords: {
    readonly currentPassword?: string;
    readonly newPassword?: string;
  }) => Promise<boolean>;

  /** Unlock existing identity with password */
  unlockIdentity: (password: string) => Promise<boolean>;

  /** Ask for the password again before the next export. */
  lockIdentity: () => void;

  /** Clear any error */
  clearError: () => void;
}

type IdentityStore = IdentityState & IdentityActions;

const sendJson = (method: string, body: object): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const useIdentityStore = create<IdentityStore>((set, get) => {
  /** Runs requests one after the other and keeps why they failed. */
  async function attempt(run: () => Promise<void>): Promise<boolean> {
    set({ loading: true, error: null });
    try {
      await run();
      return true;
    } catch (error) {
      set({ error: (error as Error).message });
      return false;
    } finally {
      set({ loading: false, initialized: true });
    }
  }

  async function check(): Promise<void> {
    const found = await loadJson<{
      hasIdentity: boolean;
      publicIdentity: IPublicIdentity | null;
      hasPassword: boolean;
      needsPassword?: boolean;
      suggestedName?: string;
    }>('Your identity could not be read', IDENTITY_URL);
    const lacksPassword = found.needsPassword === true && !found.hasPassword;
    const asksPassword = found.hasPassword || lacksPassword;
    // Typed here, unless another window set it since.
    const typed = get().asksPassword !== false && get().isUnlocked;
    set({
      hasIdentity: found.hasIdentity,
      publicIdentity: found.publicIdentity,
      suggestedName: found.suggestedName ?? null,
      asksPassword,
      lacksPassword,
      isUnlocked: asksPassword ? typed : found.hasIdentity,
    });
  }

  /** Makes the identity; false when another window did so meanwhile. */
  async function make(wanted: {
    readonly displayName?: string;
    readonly password?: string;
  }): Promise<boolean> {
    const failed = 'Your identity could not be made';
    const response = await sendRequest(
      failed,
      IDENTITY_URL,
      sendJson('POST', wanted),
    );
    if (response.status === 409) {
      await check();
      return false;
    }
    const { publicIdentity } = await readJson<{
      publicIdentity: IPublicIdentity;
    }>(failed, response);
    set({
      hasIdentity: true,
      publicIdentity,
      suggestedName: null,
      asksPassword: wanted.password !== undefined,
      lacksPassword: false,
      isUnlocked: true,
    });
    return true;
  }

  return {
    initialized: false,
    hasIdentity: false,
    publicIdentity: null,
    suggestedName: null,
    asksPassword: null,
    lacksPassword: false,
    isUnlocked: false,
    loading: false,
    error: null,

    checkIdentity: () => attempt(check),

    ensureIdentity: () =>
      attempt(async () => {
        await check();
        if (!get().hasIdentity && !get().lacksPassword) await make({});
      }),

    rename: (displayName) =>
      attempt(async () => {
        if (!get().hasIdentity) {
          if (
            !(await make({ displayName })) &&
            get().publicIdentity?.displayName !== displayName
          )
            throw new Error(
              'Another window chose a name first. Save again to change it.',
            );
          return;
        }
        await requestOk(
          'The name could not be changed',
          IDENTITY_URL,
          sendJson('PATCH', { displayName }),
        );
        const { publicIdentity } = get();
        if (publicIdentity)
          set({ publicIdentity: { ...publicIdentity, displayName } });
      }),

    changePassword: (passwords) =>
      attempt(async () => {
        const { newPassword } = passwords;
        if (!get().hasIdentity && (await make({ password: newPassword })))
          return;
        try {
          const { hasPassword } = await loadJson<{ hasPassword: boolean }>(
            'The password could not be changed',
            `${IDENTITY_URL}/password`,
            sendJson('POST', passwords),
          );
          set({ asksPassword: hasPassword, isUnlocked: true });
        } catch (error) {
          // Another window may have changed it, which decides what to ask next.
          await check().catch(() => undefined);
          throw error;
        }
      }),

    unlockIdentity: (password) =>
      attempt(async () => {
        const { publicIdentity } = await loadJson<{
          publicIdentity: IPublicIdentity;
        }>(
          'Your identity could not be unlocked',
          `${IDENTITY_URL}/unlock`,
          sendJson('POST', { password }),
        );
        set({ publicIdentity, isUnlocked: true });
      }),

    lockIdentity: () => set({ isUnlocked: false }),

    clearError: () => set({ error: null }),
  };
});

export function useIdentitySelector<T>(
  selector: (state: IdentityStore) => T,
): T {
  return useIdentityStore(selector);
}

/** Select friend code */
export const selectFriendCode = (state: IdentityStore): string | null =>
  state.publicIdentity?.friendCode || null;

// A different window may have removed the password while this one was away.
export function usePasswordRefresh(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      const state = useIdentityStore.getState();
      if (state.asksPassword && !state.loading && !isAtHomeDoor())
        void state.checkIdentity();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [enabled]);
}

/**
 * Whether to show a password field; null until the server said so. Someone who
 * came through a home door has no identity on the computer behind it.
 */
export function useAsksPassword(enabled = true): boolean | null {
  usePasswordRefresh(enabled);
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  const checkIdentity = useIdentitySelector((state) => state.checkIdentity);
  useEffect(() => {
    if (
      enabled &&
      asksPassword === null &&
      !useIdentityStore.getState().loading &&
      !isAtHomeDoor()
    )
      void checkIdentity();
  }, [enabled, asksPassword, checkIdentity]);
  return asksPassword;
}

/**
 * For a sign-in without a password: checks that this device's identity needs
 * none, and makes the identity when it is missing. Throws `missing` when a
 * password has to be typed.
 */
export async function ensureNoPassword(missing: string): Promise<undefined> {
  const state = useIdentityStore.getState;
  if (!(await state().ensureIdentity()))
    throw new Error(state().error ?? missing);
  if (state().lacksPassword) throw new Error(PASSWORD_NEEDED);
  if (state().asksPassword) throw new Error(missing);
}
