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
import { sizeRefusal } from '@/utils/gameplay/battlefield/pairs';
import { siteRefusal } from '@/utils/gameplay/battlefield/recipe';
import { trialSite } from '@/utils/gameplay/battlefield/trialSites';
import { sizeOf } from '@/utils/gameplay/boardShape';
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

/** Said where a battle or the setup page meets a stored map it cannot draw. */
export const UNREAD_MAP = 'Your saved map cannot be drawn by this version.';

// The setup lives in the tab and the browser keeps a copy, so a full storage
// or another tab's setup never changes the units of this tab's battle.
let held: ISandboxSetup | null = null;
/** The stored map this version cannot draw, until the player chooses one. */
let unread: { readonly map: unknown } | null = null;

/**
 * Whether the stored map could not be drawn. The setup page shows the first map
 * in its place, and no battle is made until the player has chosen one.
 */
export const savedMapIsUnread = (): boolean => unread !== null;

/** The player has chosen a map: the next setup saved replaces the unread one. */
export function sandboxMapChosen(): void {
  unread = null;
}

/** Drops the tab's setup, as a reload does. */
export function forgetHeldSandboxSetup(): void {
  held = null;
  unread = null;
}

/** Why this version cannot draw a generated map; nothing for any other. */
function mapRefusal(map: SandboxMap): string | undefined {
  if (map.kind !== 'generated') return undefined;
  const { recipe } = map;
  return siteRefusal(recipe.site) ?? sizeRefusal(sizeOf(recipe), recipe.site);
}

/**
 * A stored setup. Where only its map cannot be read or drawn (an older
 * generator, a site or size not offered), everything else is kept with the first map
 * of its kind.
 */
function fromStored(value: unknown): ISandboxSetup | null {
  const parsed = sandboxDraftSchema.safeParse(value);
  if (parsed.success && !mapRefusal(parsed.data.map)) return parsed.data;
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
  unread = { map };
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

/**
 * The setup a battle is made of; null when none is kept, a side is empty or its
 * map could not be read and none has been chosen since.
 */
export function readSandboxSetup(): ISandboxSetup | null {
  const draft = readSandboxDraft();
  return draft && !unread && hasBothSides(draft) ? draft : null;
}

/**
 * Keeps the setup in the tab, and in the browser if it takes it. A stored map
 * that could not be read stays stored until `sandboxMapChosen`.
 */
export function saveSandboxSetup(setup: ISandboxSetup): void {
  held = setup;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...setup, ...unread }));
  } catch {
    // The tab still has it, until a reload.
  }
}
