/**
 * Semantic reading of captured IndexedDB records: the `mekstation` stores
 * and the match log. Each captured record yields one item (a quarantine
 * set also yields one item per quarantined record). Values are decoded with
 * the snapshot codec and checked with their owners' validators; nothing is
 * repaired or dropped. Only the marks of the match log's saves are left out.
 */

import { outcomePublicationRecordSchema } from '@/engine/combatOutcomeJournal';
import { isSaveMark } from '@/lib/p2p/matchLogSaveGuard';
import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import { STORES } from '@/services/persistence/IndexedDBService';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

import type {
  ICapturedDatabase,
  ICapturedRecord,
  ICapturedStore,
} from './browserStoreTypes';

import {
  addIssue,
  asRecord,
  computeDesignContentHash,
  draftItem,
  nonEmptyString,
  type IItemDraft,
} from './browserInventoryItems';
import {
  BrowserInventoryIssueCode as Issue,
  BrowserInventoryJoinFamily as Family,
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  type IBrowserInventoryVersions,
} from './browserInventoryTypes';
import { decodeStructuredValue } from './browserSnapshotCodec';
import { MEKSTATION_BROWSER_DB_NAME } from './browserStoreCatalog';

const MATCH_STATUSES: ReadonlySet<unknown> = new Set([
  'active',
  'completed',
  'abandoned',
]);

interface IRecordContext {
  readonly location: string;
  readonly record: ICapturedRecord;
  readonly versions: IBrowserInventoryVersions;
  readonly key: unknown;
  readonly value: unknown;
  readonly readable: boolean;
}

function decodeRecord(
  db: ICapturedDatabase,
  store: ICapturedStore,
  record: ICapturedRecord,
): IRecordContext {
  const base = {
    location: `${db.name}/${store.name}`,
    record,
    versions: { database: db.version, envelope: null, schema: null },
  };
  try {
    return {
      ...base,
      key: decodeStructuredValue(record.key),
      value: decodeStructuredValue(record.value),
      readable: true,
    };
  } catch {
    return { ...base, key: null, value: null, readable: false };
  }
}

function itemFor(
  ctx: IRecordContext,
  kind: Kind,
  path = '$',
  fields: Parameters<typeof draftItem>[3] = {},
): IItemDraft {
  const item = draftItem(
    kind,
    {
      location: ctx.location,
      key: ctx.record.key,
      proof: ctx.record.proof,
      path,
    },
    ctx.versions,
    fields,
  );
  if (!ctx.readable) addIssue(item, Issue.Unreadable, 'value did not decode');
  return item;
}

/** A store keyed by a string id whose value repeats it in `field`. */
function checkStringKey(
  item: IItemDraft,
  ctx: IRecordContext,
  field: string | null,
): string | null {
  const key = nonEmptyString(ctx.key);
  if (key === null) {
    addIssue(item, Issue.MissingField, 'key is not a non-empty string');
    return null;
  }
  if (field === null || !ctx.readable) return key;
  const value = asRecord(ctx.value);
  const own = value ? value[field] : undefined;
  if (own === undefined) addIssue(item, Issue.MissingField, field);
  else if (own !== key) addIssue(item, Issue.IdKeyMismatch, field);
  return key;
}

function readCustomUnit(ctx: IRecordContext): IItemDraft {
  const item = itemFor(ctx, Kind.CustomUnitDesign);
  const id = checkStringKey(item, ctx, 'id');
  const value = asRecord(ctx.value);
  if (ctx.readable && !value) {
    addIssue(item, Issue.Unreadable, 'value is not an object');
  }
  if (value) {
    for (const field of ['chassis', 'variant']) {
      if (typeof value[field] !== 'string') {
        addIssue(item, Issue.MissingField, field);
      }
    }
  }
  item.id = id;
  item.joinKey = id ? { family: Family.CustomUnit, id } : null;
  item.designContentHash = computeDesignContentHash(ctx.value);
  return item;
}

function readUnownedById(
  ctx: IRecordContext,
  kind: Kind,
  idField: string | null,
  family: Family | null,
): IItemDraft {
  const item = itemFor(ctx, kind);
  const id = checkStringKey(item, ctx, idField);
  item.id = id;
  item.joinKey = id && family ? { family, id } : null;
  addIssue(item, Issue.NoLiveOwner, 'no reader or writer in this build');
  const campaignId = nonEmptyString(asRecord(ctx.value)?.campaignId);
  if (campaignId) {
    item.campaignId = campaignId;
    item.links.push({
      kind: LinkKind.Campaign,
      id: campaignId,
      state: 'external',
    });
  }
  return item;
}

function readUnitMetadata(ctx: IRecordContext): IItemDraft {
  const item = readUnownedById(ctx, Kind.UnitMetadata, null, null);
  item.localOnly = true;
  if (item.id) {
    item.links.push({
      kind: LinkKind.CustomDesign,
      id: item.id,
      state: 'external',
    });
  }
  return item;
}

function readFormula(ctx: IRecordContext): IItemDraft {
  const item = itemFor(ctx, Kind.Formula, '$', { localOnly: true });
  item.id = checkStringKey(item, ctx, 'equipmentId');
  if (ctx.readable && !asRecord(asRecord(ctx.value)?.formulas)) {
    addIssue(item, Issue.MissingField, 'formulas');
  }
  return item;
}

function readQuarantine(ctx: IRecordContext): IItemDraft[] {
  const set = itemFor(ctx, Kind.QuarantineSet, '$', { localOnly: true });
  const campaignId = checkStringKey(set, ctx, null);
  set.id = campaignId;
  set.campaignId = campaignId;
  if (campaignId) {
    set.links.push({
      kind: LinkKind.Campaign,
      id: campaignId,
      state: 'external',
    });
  }
  if (!ctx.readable) return [set];
  if (!Array.isArray(ctx.value)) {
    addIssue(set, Issue.Unreadable, 'value is not an array');
    return [set];
  }
  const records = ctx.value.map((entry, i) => {
    const item = itemFor(ctx, Kind.QuarantineRecord, `$[${i}]`, {
      campaignId,
      localOnly: true,
    });
    const record = asRecord(entry);
    if (!record) {
      addIssue(item, Issue.InvalidNestedEnvelope, 'record is not an object');
      return item;
    }
    if (record.campaignId !== campaignId) {
      addIssue(item, Issue.IdKeyMismatch, 'campaignId');
    }
    item.id = nonEmptyString(record.sessionUnitId);
    if (item.id === null) addIssue(item, Issue.MissingField, 'sessionUnitId');
    if (record.source === 'combat-state') {
      if (!asRecord(record.original)) {
        addIssue(item, Issue.InvalidNestedEnvelope, 'original');
      }
    } else if (record.source === 'unapplied-delta') {
      const matchId = nonEmptyString(record.matchId);
      if (!matchId) addIssue(item, Issue.MissingField, 'matchId');
      else {
        item.links.push({
          kind: LinkKind.Match,
          id: matchId,
          state: 'external',
        });
      }
      if (!asRecord(record.delta)) {
        addIssue(item, Issue.InvalidNestedEnvelope, 'delta');
      }
    } else {
      addIssue(item, Issue.InvalidNestedEnvelope, 'source');
    }
    return item;
  });
  return [set, ...records];
}

function readMatch(ctx: IRecordContext): IItemDraft {
  const item = itemFor(ctx, Kind.Match, '$', { localOnly: true });
  const id = checkStringKey(item, ctx, 'matchId');
  item.id = id;
  item.joinKey = id ? { family: Family.Match, id } : null;
  const value = asRecord(ctx.value);
  if (!value) return item;
  if (!MATCH_STATUSES.has(value.status)) {
    addIssue(item, Issue.MissingField, 'status');
  }
  if (typeof value.lastActivity !== 'string') {
    addIssue(item, Issue.MissingField, 'lastActivity');
  }
  const assigned = value.assignedCatalogUnits;
  if (assigned === undefined) return item;
  if (!Array.isArray(assigned)) {
    addIssue(item, Issue.InvalidNestedEnvelope, 'assignedCatalogUnits');
    return item;
  }
  assigned.forEach((entry) => {
    const unit = asRecord(asRecord(entry)?.unit);
    const unitRef = nonEmptyString(unit?.unitRef);
    const source = parseRosterUnitSource(unit?.unitSource);
    if (!unit || !unitRef || source.kind === 'invalid') {
      addIssue(item, Issue.InvalidNestedEnvelope, 'assignedCatalogUnits');
      return;
    }
    item.links.push(designLink(source.source, unitRef, unit.sourceVersion));
  });
  return item;
}

export function designLink(
  source: 'canonical' | 'custom',
  unitRef: string,
  sourceVersion: unknown,
): IItemDraft['links'][number] {
  return source === 'custom'
    ? {
        kind: LinkKind.CustomDesign,
        id: unitRef,
        ...(isSavedDesignVersion(sourceVersion)
          ? { version: sourceVersion }
          : {}),
        state: 'external',
      }
    : { kind: LinkKind.CanonicalUnit, id: unitRef, state: 'external' };
}

interface IEventIndex {
  /** matchId -> sequence -> event id */
  readonly byMatch: Map<string, Map<number, string | null>>;
  /** Each event item's decoded key. */
  readonly keyOf: Map<IItemDraft, readonly [string, number]>;
}

function readMatchEvent(ctx: IRecordContext, index: IEventIndex): IItemDraft {
  const item = itemFor(ctx, Kind.MatchEvent, '$', { localOnly: true });
  const key = Array.isArray(ctx.key) ? ctx.key : null;
  const value = asRecord(ctx.value);
  const matchId = nonEmptyString(key?.[0]);
  const sequence = key?.[1];
  if (!matchId || typeof sequence !== 'number') {
    addIssue(item, Issue.MissingField, 'key [matchId, sequence]');
    return item;
  }
  if (value && (value.matchId !== matchId || value.sequence !== sequence)) {
    addIssue(item, Issue.IdKeyMismatch, 'matchId/sequence');
  }
  const eventId = nonEmptyString(asRecord(value?.event)?.id);
  if (ctx.readable && !eventId) addIssue(item, Issue.MissingField, 'event.id');
  item.id = eventId;
  item.links.push({ kind: LinkKind.Match, id: matchId, state: 'external' });
  index.keyOf.set(item, [matchId, sequence]);
  const events = index.byMatch.get(matchId) ?? new Map();
  events.set(sequence, eventId);
  index.byMatch.set(matchId, events);
  return item;
}

/** A lost event between two kept ones is provable; the ends are not. */
function flagSequenceGaps(events: IItemDraft[], index: IEventIndex): void {
  for (const item of events) {
    const key = index.keyOf.get(item);
    if (!key) continue;
    const [matchId, sequence] = key;
    const sequences = index.byMatch.get(matchId);
    if (!sequences) continue;
    const lower = [...sequences.keys()].filter((s) => s < sequence);
    if (lower.length > 0 && !sequences.has(sequence - 1)) {
      addIssue(
        item,
        Issue.DanglingReference,
        `previous sequence absent (${sequence - Math.max(...lower) - 1} missing)`,
      );
    }
  }
}

function readPublication(ctx: IRecordContext, index: IEventIndex): IItemDraft {
  const item = itemFor(ctx, Kind.OutcomePublication, '$', { localOnly: true });
  const parsed = outcomePublicationRecordSchema.safeParse(ctx.value);
  if (ctx.readable && !parsed.success) {
    addIssue(item, Issue.InvalidNestedEnvelope, 'outcome publication schema');
  }
  if (!parsed.success) return item;
  const { matchId, terminalEventId, terminalSequence } = parsed.data;
  const key = Array.isArray(ctx.key) ? ctx.key : [];
  if (key[0] !== matchId || key[1] !== terminalEventId) {
    addIssue(item, Issue.IdKeyMismatch, 'matchId/terminalEventId');
  }
  item.id = matchId;
  item.links.push({ kind: LinkKind.Match, id: matchId, state: 'external' });
  const events = index.byMatch.get(matchId);
  const linked = events?.get(terminalSequence) === terminalEventId;
  item.links.push({
    kind: LinkKind.MatchEvent,
    id: terminalEventId,
    state: linked ? 'resolved' : events ? 'dangling' : 'external',
  });
  if (events && !linked) {
    addIssue(item, Issue.DanglingReference, 'terminal event not in match log');
  }
  return item;
}

export function readIndexedDbItems(
  databases: readonly ICapturedDatabase[],
): IItemDraft[] {
  const out: IItemDraft[] = [];
  const index: IEventIndex = { byMatch: new Map(), keyOf: new Map() };
  const stores = (dbName: string) =>
    databases.find((db) => db.name === dbName && db.present);
  const each = (
    dbName: string,
    storeName: string,
    read: (ctx: IRecordContext) => IItemDraft | IItemDraft[],
  ) => {
    const db = stores(dbName);
    const store = db?.stores.find((s) => s.name === storeName);
    if (!db || !store) return [];
    return store.records.flatMap((record) =>
      read(decodeRecord(db, store, record)),
    );
  };
  const mek = MEKSTATION_BROWSER_DB_NAME;
  out.push(
    ...each(mek, STORES.CUSTOM_UNITS, readCustomUnit),
    ...each(mek, STORES.UNIT_METADATA, readUnitMetadata),
    ...each(mek, STORES.CUSTOM_FORMULAS, readFormula),
    ...each(mek, STORES.PILOTS, (ctx) =>
      readUnownedById(ctx, Kind.VaultPilot, 'id', Family.Pilot),
    ),
    ...each(mek, STORES.CAMPAIGN_UNIT_INSTANCES, (ctx) =>
      readUnownedById(ctx, Kind.CampaignUnitInstance, 'id', null),
    ),
    ...each(mek, STORES.CAMPAIGN_PILOT_INSTANCES, (ctx) =>
      readUnownedById(ctx, Kind.CampaignPilotInstance, 'id', null),
    ),
    ...each(mek, STORES.LEGACY_COMBAT_STATE_QUARANTINE, readQuarantine),
  );
  const events = each(MATCH_LOG_DB_NAME, MATCH_LOG_STORES.MATCH_EVENTS, (ctx) =>
    isSaveMark(ctx.key) ? [] : readMatchEvent(ctx, index),
  );
  flagSequenceGaps(events, index);
  out.push(
    ...each(MATCH_LOG_DB_NAME, MATCH_LOG_STORES.MATCHES, readMatch),
    ...events,
    ...each(MATCH_LOG_DB_NAME, MATCH_LOG_STORES.OUTCOME_PUBLICATIONS, (ctx) =>
      readPublication(ctx, index),
    ),
  );
  return out;
}
