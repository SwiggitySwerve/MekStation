/**
 * The sandbox setup kept in this browser, and the sandbox's two addresses.
 * The setup page writes it, the battle is made of it and Reset reads it again.
 */
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { sandboxSetupSchema } from '@/utils/gameplay/sandboxSetup';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

export const SANDBOX_ROUTE = '/gameplay/sandbox';
export const SANDBOX_BATTLE_ROUTE = `/gameplay/games/${SANDBOX_BATTLE_ID}`;

const STORAGE_KEY = 'mekstation.sandbox.setup';

/** The last setup; null when none is kept or readable. */
export function readSandboxSetup(): ISandboxSetup | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const parsed = sandboxSetupSchema.safeParse(JSON.parse(stored ?? 'null'));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Keeps the setup. A browser that refuses the write is ignored. */
export function saveSandboxSetup(setup: ISandboxSetup): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(setup));
  } catch {
    // Without storage there is no sandbox battle to open.
  }
}
