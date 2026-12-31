/**
 * The automatic resets as the sandbox's menu and the round bar share them:
 * what is chosen, and whether the form is asked for.
 */
import { create } from 'zustand';

import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { readSandboxSetup, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';

const OFF: ISandboxResets = {
  unitLost: 'nothing',
  eachTurn: { damage: false, heat: false, ammo: false },
};

export const useResetsForm = create<{
  readonly shown: boolean;
  /** The setup page asked for the form of the battle it starts. */
  readonly asked: boolean;
  /** Counts the changes, so that both readers of the setup read it again. */
  readonly saved: number;
  readonly setShown: (shown: boolean) => void;
  readonly save: (resets: ISandboxResets) => void;
}>((set) => ({
  shown: false,
  asked: false,
  saved: 0,
  setShown: (shown) => set({ shown }),
  save: (resets) => {
    const setup = readSandboxSetup();
    if (setup) saveSandboxSetup({ ...setup, resets });
    set(({ saved }) => ({ saved: saved + 1 }));
  },
}));

/** The choice kept in the setup, and whether any part of it is on. */
export function useResets(): {
  readonly resets: ISandboxResets;
  readonly on: boolean;
} {
  useResetsForm((state) => state.saved);
  const resets = readSandboxSetup()?.resets ?? OFF;
  const on =
    resets.unitLost !== 'nothing' ||
    Object.values(resets.eachTurn).some(Boolean);
  return { resets, on };
}
