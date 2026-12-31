/**
 * The automatic resets as the setup page, the sandbox's menu and the round bar
 * share them: what is chosen, how it is saved, and whether the battle's form is
 * shown.
 */
import { create } from 'zustand';

import type {
  ISandboxResets,
  ISandboxSetup,
} from '@/types/battlefield/SandboxSetup';

import { readSandboxDraft, saveSandboxSetup } from '@/lib/sandbox/sandboxSetup';

const OFF: ISandboxResets = {
  unitLost: 'nothing',
  eachTurn: { damage: false, heat: false, ammo: false },
};

export const useResetsForm = create<{
  readonly shown: boolean;
  /** Counts the changes, so that both readers of the setup read it again. */
  readonly saved: number;
  readonly setShown: (shown: boolean) => void;
  /** `unsaved` is the setup to keep them in while none is stored yet. */
  readonly save: (resets: ISandboxResets, unsaved?: ISandboxSetup) => void;
}>((set) => ({
  shown: false,
  saved: 0,
  setShown: (shown) => set({ shown }),
  save: (resets, unsaved) => {
    const setup = readSandboxDraft() ?? unsaved;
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
  const resets = readSandboxDraft()?.resets ?? OFF;
  const on =
    resets.unitLost !== 'nothing' ||
    Object.values(resets.eachTurn).some(Boolean);
  return { resets, on };
}
