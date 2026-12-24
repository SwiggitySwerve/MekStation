/**
 * The only journal rows a conversion may add are one verified snapshot event
 * per auto-pinned journal campaign, with its batch, relations and head.
 * Heads come from the launch-head resolver and the fold from the solo journal
 * owner, each bound to an explicit handle rather than the service singleton.
 */
import type Database from 'better-sqlite3';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { SoloHead } from '@/types/campaign/SoloCampaign';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import {
  campaignStreamRef,
  hasJournalStream,
  resolveCampaignLaunchHead,
  type ICampaignLaunchHeadPorts,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { readSoloJournalState } from '@/lib/campaign/authority/soloJournal';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { hashState } from '@/utils/events/hashUtils';
import { itemAt } from '@/utils/indexed';

import type { ITableDiff } from './tableDiff';

import { CampaignConversionIssueCode as Code } from './campaignConversionTypes';
import { integerCell, textCell } from './tableDiff';

export type CampaignHead = SoloHead & { readonly digest?: string };

export interface IJournalTables {
  readonly events?: ITableDiff;
  readonly batches?: ITableDiff;
  readonly entityRefs?: ITableDiff;
  readonly causations?: ITableDiff;
  readonly heads?: ITableDiff;
  readonly storeState?: ITableDiff;
}

export interface IJournalPin {
  readonly campaignId: string;
  readonly shared: boolean;
  readonly before: CampaignHead;
  readonly after: CampaignHead;
  readonly selection: CampaignHouseRules;
}

export type Explain = (table: ITableDiff | undefined, key: string) => void;
export type Report = (code: Code, table: string, campaignId?: string) => void;

/** The launch head of `record` read from `db` alone. */
export function campaignHeadOn(
  db: Database.Database,
  record: SerializedCampaign,
): CampaignHead {
  const branches = new SQLiteEventHistoryBranchStore(db);
  const ports: ICampaignLaunchHeadPorts = {
    readCampaign: (id) =>
      id === record.campaignId ? { kind: 'ok', record } : { kind: 'not_found' },
    hasJournalStream: (stream) => hasJournalStream(db, stream),
    requireEffectiveHead: (stream) => branches.requireEffectiveHead(stream),
    readEffectiveStreamHead: (stream) =>
      readEffectiveStreamHead(db, branches, stream),
  };
  const head = resolveCampaignLaunchHead(ports, record.campaignId);
  if (head.kind === 'head') {
    const stream = campaignStreamRef(record.campaignId);
    const { digest } = readEffectiveStreamHead(db, branches, stream);
    return { ...head, digest };
  }
  if (head.kind === 'no-authoritative-stream')
    return { kind: 'snapshot', version: record.version };
  throw new Error('Campaign head unavailable');
}

function journalState(
  db: Database.Database,
  pin: IJournalPin,
  revision: number,
) {
  return readSoloJournalState(
    db,
    pin.campaignId,
    revision,
    undefined,
    pin.shared ? { scope: 'shared' } : undefined,
  ).journalState;
}

function rowsWhere(
  table: ITableDiff | undefined,
  column: string,
  value: string,
) {
  return (table?.added ?? []).filter(
    (key) => textCell(table?.after.get(key), column) === value,
  );
}

/** Verify one appended event; returns its commit position when it holds. */
function verifyPin(
  before: Database.Database,
  after: Database.Database,
  pin: IJournalPin,
  tables: IJournalTables,
  explain: Explain,
  report: Report,
): number | undefined {
  const fail = (table: string) => {
    report(Code.JournalMismatch, table, pin.campaignId);
    return undefined;
  };
  const { before: from, after: to } = pin;
  if (
    from.kind !== 'head' ||
    to.kind !== 'head' ||
    from.branchId !== ROOT_EVENT_BRANCH_ID ||
    to.branchId !== from.branchId ||
    to.effectiveGeneration !== from.effectiveGeneration ||
    to.revision !== from.revision + 1
  )
    return fail('event_journal_stream_heads');
  const stream = campaignStreamRef(pin.campaignId);
  const page = new SQLiteEventJournal(after).readStreamPage({
    ...stream,
    branchId: from.branchId,
    afterRevision: from.revision,
    limit: 2,
  });
  const [event] = page;
  if (
    page.length !== 1 ||
    !event ||
    event.streamRevision !== to.revision ||
    event.previousStreamEventDigest !== from.digest ||
    event.eventDigest !== to.digest
  )
    return fail('event_journal_events');
  const prior = journalState(before, pin, from.revision);
  const next = journalState(after, pin, to.revision);
  if (hashState(next) !== hashState({ ...prior, houseRules: pin.selection }))
    return fail('event_journal_events');

  const added = rowsWhere(tables.events, 'stream_id', pin.campaignId).filter(
    (key) =>
      textCell(tables.events?.after.get(key), 'stream_type') ===
      stream.streamType,
  );
  if (
    added.length !== 1 ||
    textCell(tables.events?.after.get(itemAt(added, 0)), 'event_id') !==
      event.eventId
  )
    return fail('event_journal_events');
  explain(tables.events, itemAt(added, 0));

  const batches = rowsWhere(tables.batches, 'command_id', event.commandId);
  const [batchKey] = batches;
  if (batchKey === undefined || batches.length !== 1)
    return fail('event_journal_batches');
  const batch = tables.batches?.after.get(batchKey);
  if (
    textCell(batch, 'stream_type') !== stream.streamType ||
    textCell(batch, 'stream_id') !== pin.campaignId ||
    textCell(batch, 'branch_id') !== from.branchId ||
    integerCell(batch, 'event_count') !== 1 ||
    integerCell(batch, 'first_stream_revision') !== to.revision ||
    integerCell(batch, 'last_stream_revision') !== to.revision ||
    integerCell(batch, 'first_commit_position') !== event.commitPosition ||
    integerCell(batch, 'last_commit_position') !== event.commitPosition
  )
    return fail('event_journal_batches');
  explain(tables.batches, batchKey);
  // Relations are inside the verified event digest; they may only name it.
  for (const table of [tables.entityRefs, tables.causations])
    for (const key of rowsWhere(table, 'event_id', event.eventId))
      explain(table, key);

  const heads = (tables.heads?.changed ?? []).filter(
    (key) =>
      textCell(tables.heads?.after.get(key), 'stream_id') === pin.campaignId,
  );
  const [headKey] = heads;
  if (headKey === undefined || heads.length !== 1)
    return fail('event_journal_stream_heads');
  const head = tables.heads?.after.get(headKey);
  if (
    textCell(head, 'stream_type') !== stream.streamType ||
    integerCell(head, 'stream_revision') !== to.revision ||
    textCell(head, 'event_digest') !== to.digest
  )
    return fail('event_journal_stream_heads');
  explain(tables.heads, headKey);
  return event.commitPosition;
}

/** Verifies every pin's suffix, then the store's commit position once. */
export function verifyJournalSuffix(
  before: Database.Database,
  after: Database.Database,
  pins: readonly IJournalPin[],
  tables: IJournalTables,
  explain: Explain,
  report: Report,
): number {
  const positions: number[] = [];
  for (const pin of pins) {
    try {
      const position = verifyPin(before, after, pin, tables, explain, report);
      if (position !== undefined) positions.push(position);
    } catch {
      report(Code.JournalMismatch, 'event_journal_events', pin.campaignId);
    }
  }
  const state = tables.storeState;
  if (!state || !positions.length) return positions.length;
  const [key] = state.changed;
  const start = integerCell(
    key === undefined ? undefined : state.before.get(key),
    'last_commit_position',
  );
  const end = integerCell(
    key === undefined ? undefined : state.after.get(key),
    'last_commit_position',
  );
  const expected = Array.from(
    { length: positions.length },
    (_, index) => (start ?? NaN) + index + 1,
  );
  if (
    key !== undefined &&
    state.changed.length === 1 &&
    start !== undefined &&
    end === start + positions.length &&
    hashState([...positions].sort((a, b) => a - b)) === hashState(expected)
  )
    explain(state, key);
  else report(Code.JournalMismatch, state.table);
  return positions.length;
}
