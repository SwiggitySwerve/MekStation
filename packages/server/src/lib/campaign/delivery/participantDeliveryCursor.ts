/**
 * Durable participant delivery cursors (task 5.5; design D4/D5, merging
 * the 3.2/3.5 delivery seams).
 *
 * Task 5.4 left every cursor in per-socket memory: a reconnect had to
 * supply its own, and a client that lost its cursor re-read the whole
 * stream. This records, per (campaign, grant, participant), the highest
 * per-grant delivery sequence the participant has reported APPLYING. A
 * join does not resume from it: the replica sends its own cursor, or
 * null when it holds nothing.
 *
 * Three things the record must never become:
 *
 * - **An authority on membership.** The cursor is a convenience. Every
 *   acknowledgement re-derives authorization from the grant store and
 *   the viewer resolver, so a revoked participant cannot keep moving a
 *   cursor just because a row with their name on it exists.
 * - **A channel that leaks.** An unauthorized acknowledgement gets ONE
 *   uniform refusal that reveals nothing - not whether the campaign
 *   exists, not whether the epoch is real, not how far the stream has
 *   run. "Revoked yesterday" and "never had a grant" are indistinguishable
 *   from outside.
 * - **A way to claim what was never delivered.** An acknowledgement past
 *   the highest sequence the server actually assigned is a gap, refused
 *   rather than stored, because a cursor that runs ahead of delivery
 *   would skip those events forever on the next resume.
 *
 * Sequences are only comparable WITHIN a delivery epoch, so the epoch is
 * stored beside the number and an acknowledgement naming a different one
 * is refused as foreign - reusing the task-3.3 fault vocabulary rather
 * than minting a second one.
 */

import type { Database } from 'better-sqlite3';

import type {
  ParticipantAckResult,
  IParticipantDeliveryCursor,
  IParticipantAckRequest,
} from '@/lib/events/storeCapabilityPorts';
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

import { PARTICIPANT_CURSOR_NOT_AUTHORIZED } from '@/lib/events/storeCapabilityPorts';
import {
  AuthorizedViewerError,
  isAuthorizedViewer,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

import { isCampaignGrantActive } from './CampaignGrantMembershipSource';
import {
  type IProjectCampaignStreamDeps,
  loadGrant,
  epochRequest,
} from './projectCampaignStreamForGrant';

interface ICursorRow {
  readonly campaign_id: string;
  readonly grant_id: string;
  readonly participant_id: string;
  readonly delivery_epoch_id: string;
  readonly acked_sequence: number;
}

/** What an acknowledgement reads: fewer of the projection's dependencies. */
export type ParticipantAckDeps = Pick<
  IProjectCampaignStreamDeps,
  'viewerResolver' | 'clock'
> & {
  readonly grantStore: Pick<
    IProjectCampaignStreamDeps['grantStore'],
    'getGrant'
  >;
  readonly deliveryStore: Pick<
    IProjectCampaignStreamDeps['deliveryStore'],
    'resolveEpoch' | 'readMappings'
  >;
};

/** Constant refusal, so no call site can accidentally vary the shape. */
function notAuthorized(): ParticipantAckResult {
  return Object.freeze({
    kind: 'not-authorized' as const,
    reason: PARTICIPANT_CURSOR_NOT_AUTHORIZED,
  });
}

function rowToCursor(row: ICursorRow): IParticipantDeliveryCursor {
  return {
    campaignId: row.campaign_id,
    grantId: row.grant_id,
    participantId: row.participant_id,
    deliveryEpochId: row.delivery_epoch_id,
    ackedSequence: row.acked_sequence,
  };
}

/** Reads the stored cursor, or null when this participant has none. */
export function readParticipantDeliveryCursor(
  db: Database,
  key: {
    readonly campaignId: string;
    readonly grantId: string;
    readonly participantId: string;
  },
): IParticipantDeliveryCursor | null {
  const row = db
    .prepare(
      `SELECT campaign_id, grant_id, participant_id, delivery_epoch_id,
              acked_sequence
         FROM campaign_participant_cursor
        WHERE campaign_id = ? AND grant_id = ? AND participant_id = ?`,
    )
    .get(key.campaignId, key.grantId, key.participantId) as
    | ICursorRow
    | undefined;
  return row === undefined ? null : rowToCursor(row);
}

/**
 * The highest delivery sequence the server has actually assigned in an
 * epoch. An acknowledgement beyond it is a claim about events that were
 * never sent.
 */
export function highestAssignedSequence(
  store: Pick<IProjectCampaignStreamDeps['deliveryStore'], 'readMappings'>,
  deliveryEpochId: string,
): number {
  let highest = 0;
  for (;;) {
    const page = store.readMappings(deliveryEpochId, highest, 500);
    const last = page[page.length - 1];
    if (!last) return highest;
    highest = last.deliverySequence;
  }
}

/**
 * Records a participant's applied high-water mark.
 *
 * Authorization is re-derived here rather than trusted from the socket:
 * a grant revoked mid-session must stop moving its cursor at the moment
 * of revocation, not at the moment the holder happens to disconnect.
 */
export async function recordParticipantAcknowledgement(
  db: Database,
  deps: ParticipantAckDeps,
  request: IParticipantAckRequest,
  nowIso: string,
): Promise<ParticipantAckResult> {
  if (
    !Number.isInteger(request.ackedSequence) ||
    request.ackedSequence < 0 ||
    request.deliveryEpochId.trim() === ''
  ) {
    return notAuthorized();
  }

  const grant = loadGrant(deps.grantStore, request.grantId);
  if (
    grant === null ||
    request.principal.principalId !== grant.participantId ||
    !isCampaignGrantActive(grant, deps.clock())
  ) {
    return notAuthorized();
  }

  let viewer: IAuthorizedViewer;
  try {
    viewer = await deps.viewerResolver
      .forGrant(grant.grantId)
      .resolve(request.principal, grant.campaignId);
  } catch (error) {
    if (
      error instanceof AuthorizedViewerError &&
      error.code === 'no-active-membership'
    ) {
      return notAuthorized();
    }
    throw error;
  }
  if (!isAuthorizedViewer(viewer)) {
    return notAuthorized();
  }

  const stream = epochRequest(grant.campaignId);
  const baseline = deps.deliveryStore.resolveEpoch(viewer, stream);
  if (baseline.deliveryEpochId !== request.deliveryEpochId) {
    // The participant is acknowledging a generation that is no longer
    // theirs. Advancing the cursor on it would carry a number from one
    // numbering into another, which is how a resume silently skips.
    return { kind: 'foreign-epoch', currentEpochId: baseline.deliveryEpochId };
  }

  const stored = readParticipantDeliveryCursor(db, {
    campaignId: grant.campaignId,
    grantId: grant.grantId,
    participantId: grant.participantId,
  });
  if (
    stored !== null &&
    stored.deliveryEpochId === request.deliveryEpochId &&
    request.ackedSequence <= stored.ackedSequence
  ) {
    // A re-acknowledgement is ordinary client behaviour after a retry,
    // not a fault. The cursor only ever moves forward.
    return { kind: 'stale', cursor: stored };
  }

  // Mappings are gapless and indexed by (epoch, sequence). Seek to the
  // claimed item directly. Only an out-of-range claim needs the exact head
  // for its gap response. Zero is the start of even an empty stream.
  const assigned =
    request.ackedSequence === 0 ||
    (Number.isSafeInteger(request.ackedSequence) &&
      deps.deliveryStore.readMappings(
        request.deliveryEpochId,
        request.ackedSequence - 1,
        1,
      )[0]?.deliverySequence === request.ackedSequence);
  if (!assigned) {
    const highestAssigned = highestAssignedSequence(
      deps.deliveryStore,
      request.deliveryEpochId,
    );
    if (request.ackedSequence > highestAssigned) {
      return { kind: 'gap', highestAssigned };
    }
  }

  const cursor: IParticipantDeliveryCursor = {
    campaignId: grant.campaignId,
    grantId: grant.grantId,
    participantId: grant.participantId,
    deliveryEpochId: request.deliveryEpochId,
    ackedSequence: request.ackedSequence,
  };
  db.prepare(
    `INSERT INTO campaign_participant_cursor
       (campaign_id, grant_id, participant_id, delivery_epoch_id,
        acked_sequence, updated_at)
     VALUES (@campaignId, @grantId, @participantId, @deliveryEpochId,
             @ackedSequence, @updatedAt)
     ON CONFLICT(campaign_id, grant_id, participant_id) DO UPDATE SET
       delivery_epoch_id = @deliveryEpochId,
       acked_sequence = @ackedSequence,
       updated_at = @updatedAt`,
  ).run({ ...cursor, updatedAt: nowIso });
  return { kind: 'applied', cursor };
}
