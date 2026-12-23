/**
 * Local battle-rule templates. A preset is a copy of a draft selection saved on
 * this device; applying one copies it into a campaign draft, so renaming or
 * deleting it never changes a campaign. Unreadable data is reported and kept.
 *
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { z } from 'zod';

import {
  houseRulesDraftSchema,
  type HouseRulesDraft,
} from '@/types/gameplay/HouseRules';
import { resolveHouseRules } from '@/utils/gameplay/houseRules';

export const BATTLE_RULE_PRESETS_STORAGE_KEY = 'mekstation.battleRulePresets';
export const BATTLE_RULE_PRESET_FORMAT_VERSION = 1;
export const BATTLE_RULE_PRESET_NAME_MAX_LENGTH = 60;

export interface IBattleRulePresetStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const presetNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a preset name')
  .max(
    BATTLE_RULE_PRESET_NAME_MAX_LENGTH,
    `Use ${BATTLE_RULE_PRESET_NAME_MAX_LENGTH} characters or fewer`,
  )
  .regex(/^[^\p{Cc}]*$/u, 'Remove control characters from the name');

const presetSchema = houseRulesDraftSchema.extend({
  formatVersion: z.literal(BATTLE_RULE_PRESET_FORMAT_VERSION),
  name: presetNameSchema,
});

export type IBattleRulePreset = Readonly<z.infer<typeof presetSchema>>;

export interface IBattleRulePresetCollection {
  readonly presets: readonly IBattleRulePreset[];
  /** Stored entries that failed validation; they are kept on every write. */
  readonly invalidCount: number;
  /** False when writing could destroy data this version cannot read. */
  readonly writable: boolean;
  readonly error?: string;
}

export type BattleRulePresetResult =
  | { readonly ok: true; readonly collection: IBattleRulePresetCollection }
  | { readonly ok: false; readonly error: string };

const STORAGE_UNAVAILABLE =
  'Browser storage is unavailable, so presets cannot be read or saved on this device.';
const UNREADABLE =
  'Saved battle rule presets could not be read. They were left unchanged.';
const NEWER_FORMAT =
  'Saved battle rule presets come from a newer version of MekStation. They were left unchanged.';

export function parseBattleRulePreset(
  input: unknown,
):
  | { readonly ok: true; readonly preset: IBattleRulePreset }
  | { readonly ok: false; readonly error: string } {
  const parsed = presetSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid' };
  const { formatVersion, name, baseId, baseVersion, overrides } = parsed.data;
  return {
    ok: true,
    preset: {
      formatVersion,
      name,
      baseId,
      baseVersion,
      overrides: { ...overrides },
    },
  };
}

interface IStoredState {
  readonly entries: readonly unknown[];
  readonly collection: IBattleRulePresetCollection;
}

function defaultStorage(): IBattleRulePresetStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function refused(error: string): IStoredState {
  return {
    entries: [],
    collection: { presets: [], invalidCount: 0, writable: false, error },
  };
}

function load(storage: IBattleRulePresetStorage | null): IStoredState {
  if (!storage) return refused(STORAGE_UNAVAILABLE);
  let raw: string | null;
  try {
    raw = storage.getItem(BATTLE_RULE_PRESETS_STORAGE_KEY);
  } catch {
    return refused(STORAGE_UNAVAILABLE);
  }
  if (raw === null)
    return {
      entries: [],
      collection: { presets: [], invalidCount: 0, writable: true },
    };
  let container: unknown;
  try {
    container = JSON.parse(raw);
  } catch {
    return refused(UNREADABLE);
  }
  if (
    !container ||
    typeof container !== 'object' ||
    Array.isArray(container) ||
    !('formatVersion' in container) ||
    !('presets' in container) ||
    !Array.isArray(container.presets)
  )
    return refused(UNREADABLE);
  const { formatVersion } = container;
  if (formatVersion !== BATTLE_RULE_PRESET_FORMAT_VERSION)
    return refused(
      typeof formatVersion === 'number' &&
        formatVersion > BATTLE_RULE_PRESET_FORMAT_VERSION
        ? NEWER_FORMAT
        : UNREADABLE,
    );
  const entries: readonly unknown[] = container.presets;
  const presets: IBattleRulePreset[] = [];
  for (const entry of entries) {
    const parsed = parseBattleRulePreset(entry);
    if (parsed.ok) presets.push(parsed.preset);
  }
  return {
    entries,
    collection: {
      presets,
      invalidCount: entries.length - presets.length,
      writable: true,
    },
  };
}

function store(
  storage: IBattleRulePresetStorage | null,
  entries: readonly unknown[],
): BattleRulePresetResult {
  try {
    storage!.setItem(
      BATTLE_RULE_PRESETS_STORAGE_KEY,
      JSON.stringify({
        formatVersion: BATTLE_RULE_PRESET_FORMAT_VERSION,
        presets: entries,
      }),
    );
  } catch {
    return {
      ok: false,
      error:
        'The preset could not be saved. Browser storage may be full or blocked.',
    };
  }
  return { ok: true, collection: load(storage).collection };
}

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function readBattleRulePresets(
  storage: IBattleRulePresetStorage | null = defaultStorage(),
): IBattleRulePresetCollection {
  return load(storage).collection;
}

export function saveBattleRulePreset(
  name: string,
  draft: HouseRulesDraft,
  storage: IBattleRulePresetStorage | null = defaultStorage(),
): BattleRulePresetResult {
  const parsedName = presetNameSchema.safeParse(name);
  if (!parsedName.success)
    return { ok: false, error: parsedName.error.issues[0].message };
  // Only the draft fields: a campaign revision or other settings never travel.
  // The revision passed here is a placeholder; it cannot affect the values.
  const resolved = resolveHouseRules({
    baseId: draft.baseId,
    baseVersion: draft.baseVersion,
    overrides: draft.overrides,
    revision: 1,
  });
  if (!resolved.ok)
    return {
      ok: false,
      error: 'Correct the battle rules before saving a preset',
    };
  const state = load(storage);
  if (!state.collection.writable)
    return { ok: false, error: state.collection.error ?? UNREADABLE };
  const existing = state.collection.presets.find((preset) =>
    sameName(preset.name, parsedName.data),
  );
  if (existing)
    return {
      ok: false,
      error: `A preset named “${existing.name}” already exists`,
    };
  const { baseId, baseVersion, overrides } = resolved.selection;
  const preset: IBattleRulePreset = {
    formatVersion: BATTLE_RULE_PRESET_FORMAT_VERSION,
    name: parsedName.data,
    baseId,
    baseVersion,
    overrides: { ...overrides },
  };
  return store(storage, [...state.entries, preset]);
}

export function deleteBattleRulePreset(
  name: string,
  storage: IBattleRulePresetStorage | null = defaultStorage(),
): BattleRulePresetResult {
  const state = load(storage);
  if (!state.collection.writable)
    return { ok: false, error: state.collection.error ?? UNREADABLE };
  const index = state.entries.findIndex((entry) => {
    const parsed = parseBattleRulePreset(entry);
    return parsed.ok && sameName(parsed.preset.name, name);
  });
  if (index < 0) return { ok: false, error: `Preset “${name}” was not found` };
  return store(
    storage,
    state.entries.filter((_, i) => i !== index),
  );
}
