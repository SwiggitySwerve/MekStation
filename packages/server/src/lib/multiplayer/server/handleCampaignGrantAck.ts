/**
 * CampaignGrantAck handler.
 *
 * A participant reports the highest delivery sequence it has applied and
 * the server records it durably. The joining device supplies its own cursor.
 * A second device may have applied a different prefix.
 *
 * The socket's own bound grants are the first gate: a connection may
 * only acknowledge a grant IT joined with, verified through the token at
 * join time. Without that, one authenticated socket could advance
 * another participant's cursor by naming their grant, and the cursor is
 * exactly the thing that decides what a resume skips.
 *
 * Beyond that gate the cursor module re-derives authorization itself -
 * the bound-grant map is a session fact and can be stale the moment a
 * revocation lands, which is precisely when the answer must change.
 */

import type { Database } from 'better-sqlite3';

import type { ICampaignGrantDeliveryControl } from '@/lib/campaign/delivery/campaignGrantProgress';
import type { IProjectCampaignStreamDeps } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import type { ParticipantAckResult } from '@/lib/events/storeCapabilityPorts';
import type { ICampaignClientMessage } from '@/types/multiplayer/Protocol';

import { recordParticipantAcknowledgement } from '@/lib/campaign/delivery/participantDeliveryCursor';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

/** What a socket proved at join time about one grant. */
export interface IBoundGrantSession {
  readonly campaignId: string;
  readonly participantId: string;
  readonly delivery: ICampaignGrantDeliveryControl;
}

export interface IHandleCampaignGrantAckDeps {
  readonly envelope: Extract<
    ICampaignClientMessage,
    { kind: 'CampaignGrantAck' }
  >;
  /** Grants this socket authenticated, keyed by grantId. */
  readonly boundGrants: ReadonlyMap<string, IBoundGrantSession>;
  readonly projectDeps: IProjectCampaignStreamDeps | null | undefined;
  readonly database: () => Database;
  readonly nowIso: () => string;
  readonly logger?: Pick<Console, 'warn'>;
}

/**
 * Records the acknowledgement. Returns the outcome for tests and
 * logging; the socket is never closed on a refusal, because a client
 * whose cursor claim is rejected is still a client with a valid
 * subscription - dropping it would turn a bookkeeping disagreement into
 * a reconnect storm.
 */
export async function handleCampaignGrantAck(
  deps: IHandleCampaignGrantAckDeps,
): Promise<ParticipantAckResult> {
  const unauthorized: ParticipantAckResult = {
    kind: 'not-authorized',
    reason: 'not-authorized',
  };
  if (deps.projectDeps == null) return unauthorized;

  const bound = deps.boundGrants.get(deps.envelope.grantId);
  if (bound === undefined || bound.campaignId !== deps.envelope.campaignId) {
    return unauthorized;
  }

  const cursor = {
    deliveryEpochId: deps.envelope.deliveryEpochId,
    afterSequence: deps.envelope.ackedSequence,
  };
  // Another socket can have assigned later sequences for the same grant.
  if (!bound.delivery.acceptsAck(cursor)) return unauthorized;

  try {
    const result = await recordParticipantAcknowledgement(
      deps.database(),
      deps.projectDeps,
      {
        principal: mintVerifiedPrincipal(bound.participantId),
        grantId: deps.envelope.grantId,
        deliveryEpochId: deps.envelope.deliveryEpochId,
        ackedSequence: deps.envelope.ackedSequence,
      },
      deps.nowIso(),
    );
    if (
      (result.kind === 'applied' || result.kind === 'stale') &&
      deps.boundGrants.get(deps.envelope.grantId) === bound
    ) {
      // A stale durable result can reflect another device. This socket is
      // caught up only through its own validated acknowledgement.
      bound.delivery.acknowledge(cursor);
    }
    return result;
  } catch (error) {
    // An unavailable store is infrastructure, never a verdict about the
    // holder. The cursor simply does not move; the socket stays up.
    deps.logger?.warn('campaign grant ack failed', error);
    return unauthorized;
  }
}
