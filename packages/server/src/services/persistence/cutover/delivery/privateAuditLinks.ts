/**
 * Private records and the audit rows that link to them or to committed
 * commands (campaign store). None of these tables declares a foreign key:
 * the links are identity values, so only this join can prove they survived
 * a copy. Private records and action-audit rows are never deleted (their
 * triggers refuse it), so:
 *
 * - a granted access-audit row must name a stored private record; denied
 *   rows may name refs that never existed (a not-found lookup) and are
 *   preserved;
 * - an accepted or published action-audit row must match its committed
 *   journal batch's stream and revision range when the journal holds it.
 *
 * Commands that resolve in no store are listed for review: the live
 * accepted-command wiring is later work and a match command may live only
 * in the match store. No payload, principal or reason text is read out.
 * @spec openspec/specs/campaign-replication/spec.md
 */
import type { ISqliteLinkRow } from '../links/sqliteLinkReader';

import { type IDeliveryContext, report, rowsOf, str } from './deliveryContext';
import { DeliveryIssueCode as Code } from './deliveryTypes';

const COMMITTED = new Set(['accepted', 'published']);

export function isCommittedAction(row: ISqliteLinkRow): boolean {
  return COMMITTED.has(str(row, 'lifecycle_state') ?? '');
}

/** Audit column -> journal batch column holding the same value. */
const RANGE_FIELDS = [
  ['stream_type', 'stream_type'],
  ['stream_id', 'stream_id'],
  ['committed_first_revision', 'first_stream_revision'],
  ['committed_last_revision', 'last_stream_revision'],
  ['committed_event_count', 'event_count'],
] as const;

function matchCommands(ctx: IDeliveryContext): Set<string> {
  return new Set(
    ['mp_command_receipts', 'mp_command_receipts_superseded'].flatMap((table) =>
      rowsOf(ctx.matches, table).flatMap((row) => {
        const id = str(row, 'command_id');
        return id === null ? [] : [id];
      }),
    ),
  );
}

export function checkPrivateAuditLinks(ctx: IDeliveryContext): {
  readonly records: number;
  readonly accessAudit: number;
  readonly actionAudit: number;
} {
  const records = rowsOf(ctx.campaign, 'private_record');
  const access = rowsOf(ctx.campaign, 'private_access_audit');
  const audit = rowsOf(ctx.campaign, 'action_audit');
  const refs = new Set(records.map((row) => str(row, 'opaque_ref')));
  for (const row of access) {
    if (str(row, 'result') === 'granted' && !refs.has(str(row, 'opaque_ref')))
      report(
        ctx,
        Code.PrivateAuditDangling,
        null,
        { sqlite: [row.ref] },
        `granted ${str(row, 'purpose') ?? 'access'} names no private record`,
      );
  }

  const batches = new Map<string | null, ISqliteLinkRow>(
    rowsOf(ctx.campaign, 'event_journal_batches').map((row) => [
      str(row, 'command_id'),
      row,
    ]),
  );
  const receipts = matchCommands(ctx);
  const audited = new Set(audit.map((row) => str(row, 'command_id')));
  for (const row of audit) {
    if (!isCommittedAction(row)) continue;
    const commandId = str(row, 'command_id');
    const batch = batches.get(commandId);
    if (batch) {
      const differing = RANGE_FIELDS.filter(
        ([own, theirs]) => row.cells[own] !== batch.cells[theirs],
      ).map(([own]) => own);
      if (differing.length > 0)
        report(
          ctx,
          Code.AuditRangeMismatch,
          commandId,
          { sqlite: [row.ref, batch.ref] },
          `differs from its journal batch in ${differing.join(', ')}`,
        );
    } else if (!(commandId !== null && receipts.has(commandId))) {
      report(
        ctx,
        Code.AuditCommandUnresolved,
        commandId,
        { sqlite: [row.ref] },
        `${str(row, 'lifecycle_state')} command in no journal batch or match receipt`,
      );
    }
  }

  for (const row of records) {
    const commandId = str(row, 'command_id');
    if (
      commandId !== null &&
      !audited.has(commandId) &&
      !batches.has(commandId) &&
      !receipts.has(commandId)
    )
      report(
        ctx,
        Code.PrivateRecordCommandUnresolved,
        null,
        { sqlite: [row.ref] },
        `${str(row, 'record_kind') ?? 'record'} command in no audit row, journal batch or match receipt`,
      );
  }
  return {
    records: records.length,
    accessAudit: access.length,
    actionAudit: audit.length,
  };
}
