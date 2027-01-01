/**
 * The sandbox setup kept in this browser, and the sandbox's two addresses.
 * The setup page writes it, the battle is made of it and Reset reads it again.
 */
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type {
  ISandboxSetup,
  SandboxMap,
} from '@/types/battlefield/SandboxSetup';

import { TerrainPreset } from '@/types/encounter';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { siteRefusal } from '@/utils/gameplay/battlefield/recipe';
import { trialSite } from '@/utils/gameplay/battlefield/trialSites';
import {
  hasBothSides,
  sandboxDraftSchema,
} from '@/utils/gameplay/sandboxSetup';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

export const SANDBOX_ROUTE = '/gameplay/sandbox';
export const SANDBOX_BATTLE_ROUTE = `/gameplay/games/${SANDBOX_BATTLE_ID}`;

const STORAGE_KEY = 'mekstation.sandbox.setup';

/** The maps a first visit sees, the same for everybody. */
export const FIRST_PRESET: Extract<SandboxMap, { kind: 'preset' }> = {
  kind: 'preset',
  terrain: TerrainPreset.LightWoods,
  radius: 8,
};
export const FIRST_RECIPE: IBattlefieldRecipe = {
  site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
  seed: 1,
  radius: 8,
  generatorVersion: GENERATOR_VERSION,
};

// The setup lives in the tab and the browser keeps a copy, so a full storage
// or another tab's setup never changes the units of this tab's battle.
let held: ISandboxSetup | null = null;
let mapReplaced = false;

/**
 * Whether the stored map could not be drawn and the first map stands in for
 * it, until a setup is saved.
 */
export const savedMapWasReplaced = (): boolean => mapReplaced;

/** Drops the tab's setup, as a reload does. */
export function forgetHeldSandboxSetup(): void {
  held = null;
  mapReplaced = false;
}

const refusalOf = ({ site, radius, works }: IBattlefieldRecipe) =>
  siteRefusal(site, radius, works);

/**
 * A stored setup. Where only its map cannot be read or drawn (an older
 * generator, a site not offered), everything else is kept with the first map
 * of its kind.
 */
function fromStored(value: unknown): ISandboxSetup | null {
  const parsed = sandboxDraftSchema.safeParse(value);
  if (
    parsed.success &&
    (parsed.data.map.kind !== 'generated' || !refusalOf(parsed.data.map.recipe))
  )
    return parsed.data;
  if (typeof value !== 'object' || value === null) return null;
  const { map } = value as { map?: { kind?: unknown } };
  const repaired = sandboxDraftSchema.safeParse({
    ...value,
    map:
      map?.kind === 'generated'
        ? { kind: 'generated', recipe: FIRST_RECIPE }
        : FIRST_PRESET,
  });
  if (!repaired.success) return null;
  mapReplaced = true;
  return repaired.data;
}

/** The setup as last chosen, where a side may still be empty. */
export function readSandboxDraft(): ISandboxSetup | null {
  if (held) return held;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    held = fromStored(JSON.parse(stored ?? 'null'));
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
  mapReplaced = false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(setup));
  } catch {
    // The tab still has it, until a reload.
  }
}
