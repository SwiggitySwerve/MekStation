/**
 * Hosted publication outbox against the live log and the command receipts
 * that `DurableMatchStore.appendCommandBatch` writes in one transaction:
 * each event of a committed command gets one publication row carrying the
 * same frame and command id, and one receipt covers the command's range.
 * A publication that names a missing or different frame would send what
 * the log does not hold; a receipt without its publication rows leaves an
 * event no one will ever be told about; overlapping receipts claim one
 * revision twice. Published and pending rows may interleave (a drain marks
 * only what it sent), and rows a rewind moved aside are history: neither is
 * an issue. Matches with neither outbox nor receipts predate them.
 */
import { itemAt } from '@/utils/indexed';

import type { ISqliteLinkRow } from '../links/sqliteLinkReader';
import type { IHostedDeliveryCounts } from './deliveryTypes';

import {
  groupBy,
  type IDeliveryContext,
  int,
  report,
  rowsOf,
  str,
} from './deliveryContext';
import { DeliveryIssueCode as Code } from './deliveryTypes';

const OUTBOX_SUPERSEDED = 'mp_match_outbox_superseded';
const RECEIPTS_SUPERSEDED = 'mp_command_receipts_superseded';

interface IReceipt {
  readonly row: ISqliteLinkRow;
  readonly commandId: string;
  readonly first: number;
  readonly last: number;
}

function validReceipts(
  ctx: IDeliveryContext,
  matchId: string,
  rows: readonly ISqliteLinkRow[],
): IReceipt[] {
  const valid: IReceipt[] = [];
  for (const row of rows) {
    const first = int(row, 'first_revision');
    const last = int(row, 'last_revision');
    const count = int(row, 'event_count');
    const commandId = str(row, 'command_id');
    if (
      first === null ||
      last === null ||
      count === null ||
      commandId === null ||
      first > last ||
      last - first + 1 !== count
    ) {
      report(
        ctx,
        Code.ReceiptRangeInvalid,
        matchId,
        { sqlite: [row.ref] },
        'first_revision, last_revision and event_count disagree',
      );
      continue;
    }
    valid.push({ row, commandId, first, last });
  }
  valid.sort((a, b) => a.first - b.first || a.last - b.last);
  for (let i = 1; i < valid.length; i += 1) {
    const current = itemAt(valid, i);
    const previous = itemAt(valid, i - 1);
    if (current.first <= previous.last)
      report(
        ctx,
        Code.ReceiptOverlap,
        matchId,
        { sqlite: [previous.row.ref, current.row.ref] },
        `revisions ${current.first}-${Math.min(current.last, previous.last)} claimed twice`,
      );
  }
  return valid;
}

function missingIn(
  receipt: IReceipt,
  present: ReadonlyMap<number, unknown>,
): number {
  let missing = 0;
  for (let s = receipt.first; s <= receipt.last; s += 1)
    if (!present.has(s)) missing += 1;
  return missing;
}

function checkMatch(
  ctx: IDeliveryContext,
  matchId: string,
  rows: {
    readonly events: readonly ISqliteLinkRow[];
    readonly outbox: readonly ISqliteLinkRow[];
    readonly receipts: readonly ISqliteLinkRow[];
    readonly supersededOutbox: number;
    readonly supersededReceipts: number;
  },
  counts: { legacyMatches: number },
): void {
  const events = new Map<number, ISqliteLinkRow>();
  for (const row of rows.events) {
    const sequence = int(row, 'sequence');
    if (sequence !== null) events.set(sequence, row);
  }
  const outbox = new Map<number, ISqliteLinkRow>();
  for (const row of rows.outbox) {
    const sequence = int(row, 'sequence');
    if (sequence !== null) outbox.set(sequence, row);
  }
  const hasOutbox = rows.outbox.length + rows.supersededOutbox > 0;
  if (!hasOutbox && rows.receipts.length + rows.supersededReceipts === 0) {
    if (events.size > 0) counts.legacyMatches += 1;
    return;
  }
  const receipts = validReceipts(ctx, matchId, rows.receipts);
  for (const receipt of receipts) {
    const lostEvents = missingIn(receipt, events);
    if (lostEvents > 0)
      report(
        ctx,
        Code.ReceiptEventsMissing,
        matchId,
        { sqlite: [receipt.row.ref] },
        `${lostEvents} of ${receipt.last - receipt.first + 1} committed revisions absent from the live log`,
      );
    const lostRows = hasOutbox ? missingIn(receipt, outbox) : 0;
    if (lostRows > 0)
      report(
        ctx,
        Code.ReceiptOutboxMissing,
        matchId,
        { sqlite: [receipt.row.ref] },
        `${lostRows} of ${receipt.last - receipt.first + 1} committed revisions have no publication row`,
      );
  }
  for (const [sequence, row] of outbox) {
    const event = events.get(sequence);
    if (!event) {
      report(
        ctx,
        Code.OutboxEventMissing,
        matchId,
        { sqlite: [row.ref] },
        `sequence ${sequence} ${row.cells.published_at === null ? 'pending' : 'published'}; no live event`,
      );
    } else if (str(row, 'event_json') !== str(event, 'event_json')) {
      report(
        ctx,
        Code.OutboxEventMismatch,
        matchId,
        { sqlite: [row.ref, event.ref] },
        `sequence ${sequence}: event_json differs`,
      );
    }
    // Any receipt of the command counts here, malformed ones included:
    // a bad count is already its own issue.
    const commandId = str(row, 'command_id');
    if (
      !rows.receipts.some(
        (receipt) =>
          str(receipt, 'command_id') === commandId &&
          (int(receipt, 'first_revision') ?? Infinity) <= sequence &&
          sequence <= (int(receipt, 'last_revision') ?? -Infinity),
      )
    )
      report(
        ctx,
        Code.OutboxReceiptMismatch,
        matchId,
        { sqlite: [row.ref] },
        `sequence ${sequence}: no receipt of its command_id covers it`,
      );
  }
}

/** Publication outbox and receipts of every hosted match in the copy. */
export function checkHostedPublications(
  ctx: IDeliveryContext,
): Omit<
  IHostedDeliveryCounts,
  'outcomesPending' | 'outcomesPublished' | 'outcomesReceivedAwaitingMark'
> {
  const reader = ctx.matches;
  const events = groupBy(rowsOf(reader, 'mp_match_events'), 'match_id');
  const outbox = groupBy(rowsOf(reader, 'mp_match_outbox'), 'match_id');
  const receipts = groupBy(rowsOf(reader, 'mp_command_receipts'), 'match_id');
  const supersededOutbox = groupBy(
    rowsOf(reader, OUTBOX_SUPERSEDED),
    'match_id',
  );
  const supersededReceipts = groupBy(
    rowsOf(reader, RECEIPTS_SUPERSEDED),
    'match_id',
  );
  const matchIds = new Set([
    ...rowsOf(reader, 'mp_matches').flatMap((row) => {
      const id = str(row, 'match_id');
      return id === null ? [] : [id];
    }),
    ...events.keys(),
    ...outbox.keys(),
    ...receipts.keys(),
  ]);
  const counts = { legacyMatches: 0 };
  for (const matchId of [...matchIds].sort())
    checkMatch(
      ctx,
      matchId,
      {
        events: events.get(matchId) ?? [],
        outbox: outbox.get(matchId) ?? [],
        receipts: receipts.get(matchId) ?? [],
        supersededOutbox: supersededOutbox.get(matchId)?.length ?? 0,
        supersededReceipts: supersededReceipts.get(matchId)?.length ?? 0,
      },
      counts,
    );
  const liveOutbox = rowsOf(reader, 'mp_match_outbox');
  const pending = liveOutbox.filter((row) => row.cells.published_at === null);
  return {
    matches: matchIds.size,
    outboxPending: pending.length,
    outboxPublished: liveOutbox.length - pending.length,
    outboxSuperseded: rowsOf(reader, OUTBOX_SUPERSEDED).length,
    receipts: rowsOf(reader, 'mp_command_receipts').length,
    receiptsSuperseded: rowsOf(reader, RECEIPTS_SUPERSEDED).length,
    legacyMatches: counts.legacyMatches,
  };
}
