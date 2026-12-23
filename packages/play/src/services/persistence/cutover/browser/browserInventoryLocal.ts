/**
 * Semantic reading of captured localStorage entries.
 *
 * Slot-protected campaign keys are read through the live lifecycle storage
 * owner over a read-only copy of the snapshot, so the inventory sees the
 * value this build would hydrate, and both the key and its slot stay
 * listed. The owner publishes an "outdated tab" notice when it detects an
 * overwrite; that notice is recorded as an issue and withdrawn again.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import type { StateStorage } from 'zustand/middleware';

import {
  createLifecycleAwareStorage,
  dismissOutdatedTabNotice,
  getOutdatedTabNotices,
  LIFECYCLE_SLOT_SUFFIX,
} from '@/lib/campaign/persistence/lifecycleStorage';
import { AWARD_STORE_PERSIST_VERSION } from '@/services/persistence/browserStoreNames';

import {
  campaignLink,
  flagDivergentCopies,
  readActiveCopy,
  readCampaignBody,
  readRoster,
  type CampaignCopies,
  type IEffective,
} from './browserInventoryCampaignRecords';
import {
  addIssue,
  asRecord,
  draftItem,
  nonEmptyString,
  parseJson,
  type IItemDraft,
} from './browserInventoryItems';
import {
  BrowserInventoryIssueCode as Issue,
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
} from './browserInventoryTypes';
import {
  declaredVersions,
  DRAFT_PREFIXES,
  PREFIX_KEYS,
} from './browserStoreCatalog';
import {
  BrowserRecordCategory as Category,
  type ILocalStorageEntry,
} from './browserStoreTypes';

const LOCATION = 'localStorage';

const KIND_OF: Readonly<Record<Category, Kind>> = {
  [Category.CampaignIndex]: Kind.ActiveCampaignCopy,
  [Category.CampaignRecord]: Kind.CampaignRecord,
  [Category.CampaignMissions]: Kind.CampaignMissions,
  [Category.CampaignForces]: Kind.CampaignForces,
  [Category.Roster]: Kind.Roster,
  [Category.Awards]: Kind.Awards,
  [Category.UnitDraft]: Kind.UnitDraft,
  [Category.EditorTabs]: Kind.EditorTabs,
  [Category.QuickGame]: Kind.QuickGame,
  [Category.CustomUnits]: Kind.Unrecognized,
  [Category.UnitMetadata]: Kind.Unrecognized,
  [Category.Formulas]: Kind.Unrecognized,
  [Category.Pilots]: Kind.Unrecognized,
  [Category.CampaignInstances]: Kind.Unrecognized,
  [Category.Quarantine]: Kind.Unrecognized,
  [Category.MatchEvents]: Kind.Unrecognized,
  [Category.Matches]: Kind.Unrecognized,
  [Category.PendingPublications]: Kind.Unrecognized,
  [Category.Other]: Kind.Unrecognized,
};

/** Kinds with no server family: the browser copy is the only copy. */
const LOCAL_ONLY_KINDS: ReadonlySet<Kind> = new Set([
  Kind.CampaignMissions,
  Kind.CampaignForces,
  Kind.Awards,
  Kind.UnitDraft,
  Kind.EditorTabs,
  Kind.QuickGame,
  Kind.LifecycleSlot,
  Kind.Unrecognized,
]);

interface ILocalContext {
  readonly entries: ReadonlyMap<string, ILocalStorageEntry>;
  readonly lifecycle: StateStorage;
  readonly campaignCopies: CampaignCopies;
}

function readOnlyStorage(
  entries: ReadonlyMap<string, ILocalStorageEntry>,
): StateStorage {
  return {
    getItem: (name) => entries.get(name)?.value ?? null,
    setItem: () => {
      throw new Error('inventory storage is read-only');
    },
    removeItem: () => {
      throw new Error('inventory storage is read-only');
    },
  };
}

function sourceOf(entry: ILocalStorageEntry): IEffective['source'] {
  return { location: LOCATION, key: entry.key, proof: entry.proof };
}

/** Reads through the owner, then withdraws any notice the read published. */
function readThroughOwner(
  ctx: ILocalContext,
  key: string,
): { readonly text: string | null; readonly notified: boolean } {
  const before = new Set(getOutdatedTabNotices().map((n) => n.campaignId));
  const text = ctx.lifecycle.getItem(key) as string | null;
  const added = getOutdatedTabNotices().filter(
    (n) => !before.has(n.campaignId),
  );
  for (const notice of added) dismissOutdatedTabNotice(notice.campaignId);
  return { text, notified: added.length > 0 };
}

function resolveEffective(
  ctx: ILocalContext,
  entry: ILocalStorageEntry,
  item: IItemDraft,
): IEffective {
  const { text, notified } = readThroughOwner(ctx, entry.key);
  if (notified) {
    addIssue(item, Issue.OutdatedTabWrite, 'slot kept over a later key write');
  }
  const slotKey = `${entry.key}${LIFECYCLE_SLOT_SUFFIX}`;
  const slot = ctx.entries.get(slotKey);
  if (text === null || text === entry.value || !slot) {
    return { source: sourceOf(entry), prefix: '$', text: entry.value };
  }
  addIssue(item, Issue.LifecycleSlotSupersedes, 'owner reads the slot value');
  item.links.push({
    kind: LinkKind.StorageKey,
    id: slotKey,
    state: 'resolved',
  });
  return { source: sourceOf(slot), prefix: '$.value=>$', text };
}

function readAwards(state: Record<string, unknown>, item: IItemDraft): void {
  const version = item.versions.envelope;
  if (version !== null && version > AWARD_STORE_PERSIST_VERSION) {
    addIssue(item, Issue.UnsupportedVersion, `version ${version}`);
  }
  const fields = Object.keys(state);
  if (fields.length > 0) {
    addIssue(
      item,
      Issue.ContentDroppedByMigration,
      `${fields.length} persisted field(s) the owner discards`,
    );
  }
}

function keySuffix(key: string, prefixes: readonly string[]): string | null {
  const prefix = prefixes.find((p) => key.startsWith(p));
  return prefix === undefined ? null : key.slice(prefix.length) || null;
}

function readEntry(
  ctx: ILocalContext,
  entry: ILocalStorageEntry,
): IItemDraft[] {
  const kind = entry.lifecycleSlot
    ? Kind.LifecycleSlot
    : KIND_OF[entry.category];
  const versions = {
    database: null,
    envelope: entry.envelopeVersion,
    schema: entry.schemaVersion,
  };
  const item = draftItem(kind, { ...sourceOf(entry), path: '$' }, versions, {
    localOnly: LOCAL_ONLY_KINDS.has(kind),
  });
  if (kind === Kind.LifecycleSlot) return [readSlot(ctx, entry, item)];
  if (kind === Kind.Unrecognized) {
    addIssue(item, Issue.UnrecognizedKey, 'no owner in this build');
    return [item];
  }
  const effective = resolveEffective(ctx, entry, item);
  if (effective.text !== entry.value) {
    const declared = declaredVersions(effective.text);
    item.versions = {
      database: null,
      envelope: declared.envelopeVersion,
      schema: declared.schemaVersion,
    };
  }
  const parsed = parseJson(effective.text);
  const envelope = parsed.ok ? asRecord(parsed.value) : null;
  const state = envelope ? asRecord(envelope.state) : null;
  if (!state) {
    addIssue(item, Issue.Unreadable, 'not a persisted state envelope');
    return [item];
  }
  switch (kind) {
    case Kind.ActiveCampaignCopy:
      return [
        item,
        ...readActiveCopy(ctx.campaignCopies, state, effective, item),
      ];
    case Kind.CampaignRecord: {
      const out = readCampaignBody(
        ctx.campaignCopies,
        state,
        '.state',
        effective,
        item,
      );
      const keyId = keySuffix(
        entry.key,
        PREFIX_KEYS.map(([p]) => p),
      );
      if (item.id !== null && keyId !== item.id) {
        addIssue(item, Issue.IdKeyMismatch, 'state.id');
      }
      return [item, ...out];
    }
    case Kind.CampaignMissions:
    case Kind.CampaignForces:
      campaignLink(
        item,
        keySuffix(
          entry.key,
          PREFIX_KEYS.map(([p]) => p),
        ),
      );
      return [item];
    case Kind.Roster:
      return [item, ...readRoster(state, effective, item)];
    case Kind.Awards:
      readAwards(state, item);
      return [item];
    case Kind.UnitDraft:
      item.id = keySuffix(entry.key, DRAFT_PREFIXES);
      return [item];
    default:
      return [item];
  }
}

/** A slot is verified when the owner reads it for its key, else ignored. */
function readSlot(
  ctx: ILocalContext,
  entry: ILocalStorageEntry,
  item: IItemDraft,
): IItemDraft {
  const baseKey = entry.key.slice(0, -LIFECYCLE_SLOT_SUFFIX.length);
  const base = ctx.entries.get(baseKey);
  item.id = baseKey;
  item.links.push({
    kind: LinkKind.StorageKey,
    id: baseKey,
    state: base ? 'resolved' : 'dangling',
  });
  const parsed = parseJson(entry.value);
  const slot = parsed.ok ? asRecord(parsed.value) : null;
  campaignLink(item, nonEmptyString(slot?.campaignId));
  if (!slot || typeof slot.value !== 'string') {
    addIssue(item, Issue.Unreadable, 'not a lifecycle slot');
    return item;
  }
  const read = base
    ? readThroughOwner(ctx, baseKey).text === slot.value
    : false;
  if (!base) addIssue(item, Issue.DanglingReference, 'base key absent');
  else if (!read)
    addIssue(item, Issue.LifecycleSlotIgnored, 'owner reads the key');
  return item;
}

export function readLocalStorageItems(
  entries: readonly ILocalStorageEntry[],
): IItemDraft[] {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const ctx: ILocalContext = {
    entries: byKey,
    lifecycle: createLifecycleAwareStorage(readOnlyStorage(byKey)),
    campaignCopies: new Map(),
  };
  const out = entries.flatMap((entry) => readEntry(ctx, entry));
  flagDivergentCopies(ctx.campaignCopies);
  return out;
}
