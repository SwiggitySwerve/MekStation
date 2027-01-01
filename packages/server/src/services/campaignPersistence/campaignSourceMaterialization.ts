/** The write that stamps a campaign row with its `sourceReplayFence`. */

import type Database from 'better-sqlite3';

import type {
  ICampaignSourceReplayFence,
  SerializedCampaign,
} from '@/types/campaign/SerializedCampaign';

import { notifyAfterCampaignWrite } from '@/lib/campaign/delivery/campaignSaveNotices';

export type CampaignMaterializeResult =
  | { readonly kind: 'ok'; readonly version: number }
  /** The row already stands AT this watermark; a second apply is not a write. */
  | { readonly kind: 'noop'; readonly reason: 'already-at-fence' }
  /** The caller stands BEHIND the row's watermark; applying would regress it. */
  | { readonly kind: 'refused'; readonly reason: 'stale-replay-fence' }
  /** Something else moved the row since the caller read it. */
  | { readonly kind: 'conflict'; readonly currentVersion: number };

/**
 * Write a source materialization of the campaigns row, under a compare-and-swap,
 * stamping the `sourceReplayFence` the write is judged by next time.
 *
 * The caller owns the transaction: the handle is inside the journal's prepared
 * transaction, so no rival write fits between the read, the append and this.
 *
 * The fence is judged BEFORE the compare-and-swap, because a replay carries the
 * version it read before the row moved and must be a silent no-op.
 *
 * The fence is stamped here and never accepted from the caller.
 */
export function materializeCampaignSourceRow(
  db: Database.Database,
  args: {
    readonly campaignId: string;
    /** Row `version` the caller read; the compare-and-swap token. */
    readonly expectedRowVersion: number;
    /** Journal revision this materialization covers, inclusive. */
    readonly fenceRevision: number;
    /** The record the row becomes, before the fence is stamped on it. */
    readonly record: SerializedCampaign;
    readonly nextVersion: number;
  },
): CampaignMaterializeResult {
  const row = db
    .prepare('SELECT version, payload FROM campaigns WHERE id = ?')
    .get(args.campaignId) as
    | { readonly version: number; readonly payload: string }
    | undefined;
  if (row === undefined) {
    // The row was deleted since the caller read it.
    return { kind: 'conflict', currentVersion: 0 };
  }

  const storedFence = storedReplayFenceOf(row.payload);
  if (storedFence !== null) {
    if (storedFence.rootPublicRevision === args.fenceRevision) {
      return { kind: 'noop', reason: 'already-at-fence' };
    }
    if (storedFence.rootPublicRevision > args.fenceRevision) {
      return { kind: 'refused', reason: 'stale-replay-fence' };
    }
  }

  if (row.version !== args.expectedRowVersion) {
    return { kind: 'conflict', currentVersion: row.version };
  }

  const stored: SerializedCampaign = {
    ...args.record,
    version: args.nextVersion,
    sourceReplayFence: { rootPublicRevision: args.fenceRevision },
  };
  const changes = db
    .prepare(
      'UPDATE campaigns SET payload = ?, version = ? WHERE id = ? AND version = ?',
    )
    .run(
      JSON.stringify(stored),
      stored.version,
      args.campaignId,
      args.expectedRowVersion,
    ).changes;
  // The predicate is redundant inside the prepared transaction and is kept
  // anyway: a CAS that only holds because of where it is called from is one
  // refactor away from not holding at all.
  if (changes === 0) {
    return { kind: 'conflict', currentVersion: row.version };
  }
  notifyAfterCampaignWrite(db, args.campaignId, stored.version);
  return { kind: 'ok', version: stored.version };
}

/** A client may send the fence back but never sets it. */
export function withoutClientFence(
  record: SerializedCampaign,
): SerializedCampaign {
  const { sourceReplayFence: _, ...rest } = record;
  return rest;
}

/**
 * Read the stored row's fence without hydrating it. Total: an unreadable or
 * unshaped payload simply carries no fence, which leaves the guards inert
 * rather than throwing out of a caller's transaction.
 */
export function storedReplayFenceOf(
  payload: string,
): ICampaignSourceReplayFence | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const fence = (parsed as { readonly sourceReplayFence?: unknown })
    .sourceReplayFence;
  if (typeof fence !== 'object' || fence === null) return null;
  const revision = (fence as { readonly rootPublicRevision?: unknown })
    .rootPublicRevision;
  return typeof revision === 'number' ? { rootPublicRevision: revision } : null;
}

/**
 * The write for a caller that read the row in this same transaction, where no
 * refusal can happen. Throwing rolls the transaction back, append included,
 * so a ledger entry never survives a materialization that did not apply.
 */
export function applyCampaignSourceRow(
  db: Database.Database,
  campaignId: string,
  context: {
    readonly fenceRevision: number;
    readonly sourceRecord: {
      readonly expectedRowVersion: number;
      readonly record: SerializedCampaign;
      readonly version: number;
    };
  },
): void {
  const { sourceRecord } = context;
  const materialized = materializeCampaignSourceRow(db, {
    campaignId,
    expectedRowVersion: sourceRecord.expectedRowVersion,
    fenceRevision: context.fenceRevision,
    record: sourceRecord.record,
    nextVersion: sourceRecord.version,
  });
  if (materialized.kind !== 'ok') {
    throw new Error(
      `Source materialization did not apply: ${materialized.kind}`,
    );
  }
}
