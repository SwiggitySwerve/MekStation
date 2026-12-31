/**
 * The sandbox setup kept in this browser, and the sandbox's two addresses.
 * The setup page writes it, the battle is made of it and Reset reads it again.
 */
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import {
  hasBothSides,
  sandboxDraftSchema,
} from '@/utils/gameplay/sandboxSetup';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

export const SANDBOX_ROUTE = '/gameplay/sandbox';
export const SANDBOX_BATTLE_ROUTE = `/gameplay/games/${SANDBOX_BATTLE_ID}`;

const STORAGE_KEY = 'mekstation.sandbox.setup';

// The setup lives in the tab and the browser keeps a copy, so a full storage
// or another tab's setup never changes the units of this tab's battle.
let held: ISandboxSetup | null = null;

/** Drops the tab's setup, as a reload does. */
export function forgetHeldSandboxSetup(): void {
  held = null;
}

/** The setup as last chosen, where a side may still be empty. */
export function readSandboxDraft(): ISandboxSetup | null {
  if (held) return held;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const parsed = sandboxDraftSchema.safeParse(JSON.parse(stored ?? 'null'));
    held = parsed.success ? parsed.data : null;
  } catch {
    held = null;
  }
  return held;
}

/** The setup a battle is made of; null when none is kept or a side is empty. */
export function readSandboxSetup(): ISandboxSetup | null {
  const draft = readSandboxDraft();
  return draft && hasBothSides(draft) ? draft : null;
}

/** Keeps the setup in the tab, and in the browser if it takes it. */
export function saveSandboxSetup(setup: ISandboxSetup): void {
  held = setup;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(setup));
  } catch {
    // The tab still has it, until a reload.
  }
}
