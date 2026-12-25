/**
 * Rebuild refusal (add-authoritative-history-branches task 2.2; design D2).
 *
 * One read, taken before a command is allowed to append: is a correction
 * rebuilding this stream right now?
 *
 * - **Ask this before comparing an expected head.** A client arriving
 *   mid-rebuild is very often also stale, because the head it knows is the
 *   one the rebuild is about to replace. Answering `STALE_BRANCH` would
 *   send it to resync against a head that is on its way out, and it would
 *   arrive stale again. The rebuild verdict is the one still true a moment
 *   from now.
 * - **Nothing is queued.** The verdict is the RETURN VALUE of a synchronous
 *   call. There is no queue, no timer, and no promise a caller could be
 *   holding while work drains later - so "refused during rebuild" cannot
 *   quietly become "applied after activation". A refused command leaves no
 *   trace at all: this function reads, and never writes.
 *
 * Expiry releases the stream BY THE CLOCK, not by a write. `readLiveLease`
 * stops reporting a lapsed lease the instant it lapses, so commands resume
 * with no reaper having to run. A write-based release would be one more
 * thing that can fail, and its failure mode is a stream blocked forever by
 * a lease whose owner is already gone.
 */

import type { IEventHistoryStreamRef } from './EventHistoryBranchContract';
import type {
  IActiveBranchHead,
  IBranchHeadReader,
} from './EventHistoryExpectedHead';

import { readActiveBranchHead } from './EventHistoryExpectedHead';

/**
 * What a client refused mid-rebuild should do: come back. Deliberately not
 * "resync" - the head it would resync to is the one being replaced.
 */
export const REBUILD_RETRY_ACTION = 'retry-after-rebuild' as const;

const PROJECTION_REBUILDING_CODE = 'PROJECTION_REBUILDING' as const;

/** The refusal of a command that arrives while its stream is rebuilding. */
export interface StreamRebuildRefusal {
  readonly kind: 'rebuilding';
  readonly code: typeof PROJECTION_REBUILDING_CODE;
  /** Always true: the stream reopens on expiry, release, or activation. */
  readonly retryable: true;
  readonly leaseId: string;
  readonly owner: string;
  readonly fencingEpoch: number;
  readonly activeHead: IActiveBranchHead;
  readonly action: typeof REBUILD_RETRY_ACTION;
}

/** The one lease read the refusal needs: who is rebuilding this stream now. */
export interface ILiveLeaseReader {
  readLiveLease(stream: IEventHistoryStreamRef): {
    readonly leaseId: string;
    readonly owner: string;
    readonly fencingEpoch: number;
  } | null;
}

/**
 * Is a correction lease live on this stream?
 *
 * Returns null when no rebuild is running - which is not the same as
 * "admitted": a caller that can compare an expected head still has to.
 *
 * `currentRevision` is the journal revision the caller already read, kept a
 * parameter rather than a second read so the whole decision is taken against
 * one instant the caller controls.
 *
 * The lease id, owner, and epoch ride on the verdict because the authority
 * needs them - they are what a resuming owner or an operator matches
 * against. Player-facing serialization redacts identifiers a viewer may not
 * see (design D5); that projection is the wire layer's job, not this
 * function's.
 */
export function readRebuildRefusal(
  branches: IBranchHeadReader,
  leases: ILiveLeaseReader,
  stream: IEventHistoryStreamRef,
  currentRevision: number,
): StreamRebuildRefusal | null {
  const live = leases.readLiveLease(stream);
  if (live === null) return null;
  return Object.freeze({
    kind: 'rebuilding',
    code: PROJECTION_REBUILDING_CODE,
    retryable: true,
    leaseId: live.leaseId,
    owner: live.owner,
    fencingEpoch: live.fencingEpoch,
    activeHead: readActiveBranchHead(branches, stream, currentRevision),
    action: REBUILD_RETRY_ACTION,
  });
}
