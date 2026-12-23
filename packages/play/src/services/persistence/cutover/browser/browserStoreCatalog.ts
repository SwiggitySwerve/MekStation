/**
 * Which browser stores the rehearsal knows and how it labels their records.
 *
 * Store and key names come from their owners wherever the owner exports them;
 * a test still opens the real `mekstation` owner and pins its stores.
 * Labels are for reporting only: every localStorage key is captured whatever
 * its label, so a stale label can never drop data.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import {
  CAMPAIGN_STORE_PERSIST_NAME,
  LIFECYCLE_SLOT_SUFFIX,
} from '@/lib/campaign/persistence/lifecycleStorage';
import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { AWARD_STORE_PERSIST_NAME } from '@/services/persistence/browserStoreNames';
import { getCustomizerDraftStorageKey } from '@/services/persistence/customizerDraftKeys';
import {
  DB_NAME,
  DB_VERSION,
  STORES,
} from '@/services/persistence/IndexedDBService';
import { QUICK_GAME_STORAGE_KEY } from '@/types/quickgame/QuickGameInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { BrowserRecordCategory, type IDatabaseSpec } from './browserStoreTypes';

export const MEKSTATION_BROWSER_DB_NAME = DB_NAME;
export const MEKSTATION_BROWSER_DB_VERSION = DB_VERSION;

export const DEFAULT_BROWSER_DATABASES: readonly IDatabaseSpec[] = [
  {
    name: MEKSTATION_BROWSER_DB_NAME,
    maxVersion: MEKSTATION_BROWSER_DB_VERSION,
    stores: {
      [STORES.CUSTOM_UNITS]: BrowserRecordCategory.CustomUnits,
      [STORES.UNIT_METADATA]: BrowserRecordCategory.UnitMetadata,
      [STORES.CUSTOM_FORMULAS]: BrowserRecordCategory.Formulas,
      [STORES.PILOTS]: BrowserRecordCategory.Pilots,
      [STORES.CAMPAIGN_UNIT_INSTANCES]: BrowserRecordCategory.CampaignInstances,
      [STORES.CAMPAIGN_PILOT_INSTANCES]:
        BrowserRecordCategory.CampaignInstances,
      [STORES.LEGACY_COMBAT_STATE_QUARANTINE]: BrowserRecordCategory.Quarantine,
    },
  },
  {
    name: MATCH_LOG_DB_NAME,
    maxVersion: MATCH_LOG_DB_VERSION,
    stores: {
      [MATCH_LOG_STORES.MATCH_EVENTS]: BrowserRecordCategory.MatchEvents,
      [MATCH_LOG_STORES.MATCHES]: BrowserRecordCategory.Matches,
      [MATCH_LOG_STORES.OUTCOME_PUBLICATIONS]:
        BrowserRecordCategory.PendingPublications,
    },
  },
];

/** Zustand persist names; the editor-tab owners keep theirs module-private. */
const EXACT_KEYS: Readonly<Record<string, BrowserRecordCategory>> = {
  [CAMPAIGN_STORE_PERSIST_NAME]: BrowserRecordCategory.CampaignIndex,
  [CAMPAIGN_ROSTER_STORE_NAME]: BrowserRecordCategory.Roster,
  [AWARD_STORE_PERSIST_NAME]: BrowserRecordCategory.Awards,
  'megamek-tab-manager': BrowserRecordCategory.EditorTabs,
  'megamek-multi-unit-store': BrowserRecordCategory.EditorTabs,
  [QUICK_GAME_STORAGE_KEY]: BrowserRecordCategory.QuickGame,
};

export const PREFIX_KEYS: readonly (readonly [
  string,
  BrowserRecordCategory,
])[] = [
  ['campaign-', BrowserRecordCategory.CampaignRecord],
  ['missions-', BrowserRecordCategory.CampaignMissions],
  ['forces-', BrowserRecordCategory.CampaignForces],
];

/** Draft prefixes derived from the customizer's own key builder. */
export const DRAFT_PREFIXES: readonly string[] = [
  ...new Set(
    Object.values(UnitType).map((unitType) =>
      getCustomizerDraftStorageKey({ unitId: '', unitType }),
    ),
  ),
];

export function classifyLocalStorageKey(key: string): {
  readonly category: BrowserRecordCategory;
  readonly lifecycleSlot: boolean;
} {
  const lifecycleSlot = key.endsWith(LIFECYCLE_SLOT_SUFFIX);
  const base = lifecycleSlot
    ? key.slice(0, -LIFECYCLE_SLOT_SUFFIX.length)
    : key;
  const exact = EXACT_KEYS[base];
  if (exact) return { category: exact, lifecycleSlot };
  if (DRAFT_PREFIXES.some((prefix) => base.startsWith(prefix))) {
    return { category: BrowserRecordCategory.UnitDraft, lifecycleSlot };
  }
  const prefixed = PREFIX_KEYS.find(([prefix]) => base.startsWith(prefix));
  return {
    category: prefixed ? prefixed[1] : BrowserRecordCategory.Other,
    lifecycleSlot,
  };
}

/** Reads declared versions without interpreting or migrating the value. */
export function declaredVersions(value: string): {
  readonly envelopeVersion: number | null;
  readonly schemaVersion: number | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { envelopeVersion: null, schemaVersion: null };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { envelopeVersion: null, schemaVersion: null };
  }
  const envelope = parsed as { version?: unknown; state?: unknown };
  const state = envelope.state as { schemaVersion?: unknown } | null;
  return {
    envelopeVersion:
      typeof envelope.version === 'number' ? envelope.version : null,
    schemaVersion:
      state &&
      typeof state === 'object' &&
      typeof state.schemaVersion === 'number'
        ? state.schemaVersion
        : null,
  };
}
