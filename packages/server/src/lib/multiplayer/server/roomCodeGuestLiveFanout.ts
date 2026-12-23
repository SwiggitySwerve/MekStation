/**
 * Live grant-channel ingest for a room-code guest (task 3.5; wire
 * emission removed by the finding #12 delivery unification).
 *
 * Grant frames stay off the client wire entirely. Delivery items are
 * ingested into the durable replica (offset after the hydration
 * snapshot) so a rejoin hydrates current state; the client's live
 * CampaignEvent frames come from the session's single scoped live
 * sink (`CampaignSyncSession.attachLiveParticipant`), the same path
 * the host and member arms use, so projection state can never decide
 * whether a committed event reaches a connected client.
 *
 * Each projected page's public committed rules reach the replica as a
 * replica-owned rules fact in the same serialized chain, after that page's
 * items. A page whose rules commit was withheld delivers no item, so this is
 * how an active guest's replica follows a later change or clear; the first
 * page of a rejoin refreshes a replica written before these facts existed.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { IDeliveryCursor } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type {
  ICampaignGrantCommittedRules,
  ICampaignGrantLiveSource,
} from '@/lib/campaign/delivery/campaignGrantChannelSession';
import type { IProjectCampaignStreamDeps } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import type { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';
import type { IVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IErrorCode, IServerMessage } from '@/types/multiplayer/Protocol';

import {
  offsetProjectorItemsForReplica,
  ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET,
} from '@/lib/campaign/coop/roomCodeGuestHydration';
import { startCampaignGrantChannelSession } from '@/lib/campaign/delivery/campaignGrantChannelSession';
import {
  CAMPAIGN_EVENT_TYPES,
  isCampaignEventScope,
} from '@/types/campaign/CampaignSync';

export interface IRoomCodeGuestLiveFanoutDeps {
  readonly matchId: string;
  readonly campaignId: string;
  readonly grantId: string;
  readonly principal: IVerifiedPrincipal;
  readonly projectDeps: IProjectCampaignStreamDeps;
  readonly liveSource: ICampaignGrantLiveSource;
  readonly replica: SQLiteCampaignReplicaStore;
  readonly cleanupFns: Set<() => void>;
  readonly nowIso: () => string;
  readonly closeTyped: (code: IErrorCode, reason: string) => void;
}

/**
 * Starts the per-grant live session from an already-hydrated cursor.
 * Ingest is serialized so two wakeups cannot interleave replica writes.
 * Resolves once the join's own pages are written, so a rejoin reads a
 * replica that already holds the current rules.
 */
export async function attachRoomCodeGuestLiveSession(
  deps: IRoomCodeGuestLiveFanoutDeps,
  cursor: IDeliveryCursor,
): Promise<void> {
  let ingestChain = Promise.resolve();
  /** Serializes replica writes; a gap/collision closes the socket. */
  const enqueue = function (work: () => Promise<void>): void {
    ingestChain = ingestChain.then(work).catch(function () {
      deps.closeTyped('INTERNAL_ERROR', 'replica-ingest-failed');
    });
  };

  await startCampaignGrantChannelSession(
    {
      socketSend: function (message) {
        enqueue(function () {
          return fanOutGrantFrame(deps, message);
        });
      },
      closeTyped: deps.closeTyped,
      matchId: deps.matchId,
      campaignId: deps.campaignId,
      grantId: deps.grantId,
      principal: deps.principal,
      projectDeps: deps.projectDeps,
      liveSource: deps.liveSource,
      cleanupFns: deps.cleanupFns,
      nowIso: deps.nowIso,
      nullCursorBackfill: 'snapshot-plus-tail',
      onCommittedRules: function (rules) {
        enqueue(function () {
          return recordCommittedRules(deps, rules);
        });
      },
    },
    cursor,
  );
  await ingestChain;
}

/**
 * Records a page's committed rules at the replica row its cursor maps to.
 * A fact that no longer names the stored head (a failed ingest already
 * closed the socket, or another socket moved on) is simply not written.
 */
async function recordCommittedRules(
  deps: IRoomCodeGuestLiveFanoutDeps,
  rules: ICampaignGrantCommittedRules,
): Promise<void> {
  await deps.replica.recordCommittedRules(deps.campaignId, deps.grantId, {
    deliveryEpochId: rules.deliveryEpochId,
    throughDeliverySequence:
      rules.afterSequence + ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET,
    houseRules: rules.houseRules,
  });
}

/**
 * Ingests live delivery items into the durable replica. Nothing here
 * reaches the client socket: live wire delivery is the session's
 * unified scoped sink (finding #12), and grant-only kinds plus empty
 * join handshakes are simply consumed.
 */
async function fanOutGrantFrame(
  deps: IRoomCodeGuestLiveFanoutDeps,
  message: IServerMessage,
): Promise<void> {
  if (message.kind !== 'CampaignGrantDelivery') {
    return;
  }
  if (message.items.length === 0) {
    return;
  }
  const items = grantItemsFromWire(message.items);
  if (items === null) {
    deps.closeTyped('INTERNAL_ERROR', 'grant-channel-internal');
    return;
  }
  const ingested = await deps.replica.ingest(deps.campaignId, deps.grantId, {
    deliveryEpochId: message.deliveryEpochId,
    items: offsetProjectorItemsForReplica(items),
  });
  if (ingested.kind !== 'applied' && ingested.kind !== 'duplicate') {
    deps.closeTyped('INTERNAL_ERROR', ingested.reason);
  }
}

const CAMPAIGN_EVENT_TYPE_SET: ReadonlySet<string> = new Set(
  CAMPAIGN_EVENT_TYPES,
);

/** True when value is a non-null object record (not an array). */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * True when the projected event has the grant-wire shape (no source
 * sequence). Rejects a `sequence` key so a journal position cannot
 * leak onto the replica or the guest CampaignEvent frame.
 */
function isProjectedGrantEvent(
  value: unknown,
): value is ICampaignGrantDeliveryItem['event'] {
  if (!isRecord(value)) return false;
  if ('sequence' in value) return false;
  if (typeof value['campaignId'] !== 'string') return false;
  if (typeof value['ts'] !== 'string') return false;
  if (typeof value['authorPlayerId'] !== 'string') return false;
  if (typeof value['type'] !== 'string') return false;
  if (!CAMPAIGN_EVENT_TYPE_SET.has(value['type'])) return false;
  if (!isCampaignEventScope(value['scope'])) return false;
  if (!isRecord(value['payload'])) return false;
  return true;
}

/**
 * Rebuilds typed delivery items from a CampaignGrantDelivery frame.
 * Null means the frame was not a grant page and must not be ingested.
 */
function grantItemsFromWire(
  items: readonly {
    readonly deliverySequence: number;
    readonly event: unknown;
  }[],
): readonly ICampaignGrantDeliveryItem[] | null {
  const parsed: ICampaignGrantDeliveryItem[] = [];
  for (const item of items) {
    if (!Number.isSafeInteger(item.deliverySequence)) return null;
    if (item.deliverySequence < 1) return null;
    if (!isProjectedGrantEvent(item.event)) return null;
    parsed.push({
      deliverySequence: item.deliverySequence,
      event: item.event,
    });
  }
  return parsed;
}
