/**
 * Room-code guest hydration helpers (task 3.5).
 *
 * These helpers seed the guest snapshot from the host-log genesis state
 * the shared baseline law admits to a room-code guest (a campaign-scope
 * grant: never a migration import), then fold the projector's in-scope
 * items. Since the projector applies the same law, an admitted genesis
 * also arrives among its items, and re-folding it is idempotent.
 * Replica rows reserve sequence 1 for that hydration snapshot so
 * lastCursor maps back onto the grant channel without re-sending
 * history.
 *
 * The page's committed battle rules are public even when the baseline law
 * withheld the save that committed them, so the hydration snapshot carries
 * the grant's view (`campaignGrantPageView`) and the projector head it
 * represents. Its replica reader (`foldRoomCodeGuestReplica`) keeps those
 * rules over the re-folded history the snapshot already covers, and after
 * join takes them from the replica's latest committed-rules fact, which the
 * live session records for every page, quiet ones included.
 *
 * @see openspec/changes/archive/2026-12-09-design-campaign-authority-and-sync/tasks.md (3.5)
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { IDeliveryCursor } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignReplicaCommittedRules } from '@/lib/campaign/replica/campaignReplicaTypes';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import {
  campaignGrantItemToReplayEvent,
  foldCampaignGrantDeliveryItems,
} from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { grantAllowsScope } from '@/lib/campaign/grants/campaignGrantGuards';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import {
  campaignCommittedHouseRules,
  withCommittedHouseRules,
} from '@/lib/campaign/sync/campaignPublicHouseRules';
import { campaignViewerVisibleEvents } from '@/lib/campaign/sync/campaignViewerProjection';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { ROOM_CODE_GUEST_GRANT_SCOPES } from './resolveOrIssueRoomCodeGuestGrant';

/**
 * Replica sequence 1 is the composed hydration snapshot. Projector
 * deliverySequence N is stored as N + this offset so live items stay
 * contiguous after the snapshot row.
 */
export const ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET = 1;

export interface IRoomCodeGuestHydration {
  readonly state: ICampaignAuthoritativeState;
  readonly replicaItems: readonly ICampaignGrantDeliveryItem[];
  readonly projectorHead: number;
}

/**
 * State of the first stored CampaignSnapshotPublished in the host log
 * that the shared baseline law admits to a room-code guest grant
 * (campaignViewerVisibleEvents over ROOM_CODE_GUEST_GRANT_SCOPES): the
 * co-op open() genesis. A migration import is never admitted, and its
 * refusal latches, so no later full-state row is admitted either; null
 * when nothing is admitted.
 */
export function genesisStateFromHostLog(
  hostEvents: readonly ICampaignEvent[],
): ICampaignAuthoritativeState | null {
  const visible = campaignViewerVisibleEvents(hostEvents, roomCodeGuestAdmits);
  for (const event of visible) {
    if (event.type === 'CampaignSnapshotPublished') {
      return event.payload.state;
    }
  }
  return null;
}

/**
 * Highest projector deliverySequence in a page, or 0 when the grant
 * has no in-scope incrementals yet.
 */
export function projectorHeadFromItems(
  items: readonly ICampaignGrantDeliveryItem[],
): number {
  const last = items[items.length - 1];
  return last === undefined ? 0 : last.deliverySequence;
}

/**
 * Seeds from genesis (shared ledger at open) then folds projector
 * items. Out-of-scope events never appear in `projectedItems`, so GM
 * incrementals committed after open cannot enter this state.
 */
export function composeRoomCodeGuestState(
  campaignId: string,
  hostEvents: readonly ICampaignEvent[],
  projectedItems: readonly ICampaignGrantDeliveryItem[],
): ICampaignAuthoritativeState {
  const genesis = genesisStateFromHostLog(hostEvents);
  let state = genesis ?? createEmptyCampaignState(campaignId);
  for (const item of projectedItems) {
    state = applyCampaignEvent(state, campaignGrantItemToReplayEvent(item));
  }
  return state;
}

/**
 * Maps a replica cursor (offset sequences) back to the grant-channel
 * cursor the projector understands. Sequence 1 is the hydration
 * snapshot, so projector afterSequence is replica afterSequence - 1.
 */
export function grantCursorFromReplicaCursor(
  replicaCursor: IDeliveryCursor,
): IDeliveryCursor {
  const projectorAfter = replicaCursor.afterSequence - 1;
  return {
    deliveryEpochId: replicaCursor.deliveryEpochId,
    afterSequence: projectorAfter < 0 ? 0 : projectorAfter,
  };
}

/**
 * Shifts projector items by the hydration offset so they append after
 * replica sequence 1.
 */
export function offsetProjectorItemsForReplica(
  items: readonly ICampaignGrantDeliveryItem[],
): readonly ICampaignGrantDeliveryItem[] {
  // Spread rather than rebuild: writing `{deliverySequence, event}` as a
  // fresh literal widens `event.type` to the whole CampaignEventType
  // union and unpairs it from its narrowed payload, so the result no
  // longer satisfies the discriminated item type.
  return items.map(function (item) {
    return {
      ...item,
      deliverySequence:
        item.deliverySequence + ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET,
    };
  });
}

/**
 * Builds the replica backfill page: hydration snapshot at sequence 1
 * plus offset incrementals. The snapshot already includes those
 * incrementals; re-folding them is idempotent for absolute payloads.
 * `grantView` is the projecting page's view of the composed state
 * (`campaignGrantPageView`), which adds its public committed rules; the
 * snapshot's `revision` is the projector head it represents.
 */
export function buildRoomCodeGuestHydration(
  campaignId: string,
  hostEvents: readonly ICampaignEvent[],
  projectedItems: readonly ICampaignGrantDeliveryItem[],
  deliveryEpochId: string,
  ts: string,
  authorPlayerId: string,
  grantView: (
    state: ICampaignAuthoritativeState,
  ) => ICampaignAuthoritativeState = (state) => state,
): IRoomCodeGuestHydration {
  const state = grantView(
    composeRoomCodeGuestState(campaignId, hostEvents, projectedItems),
  );
  const projectorHead = projectorHeadFromItems(projectedItems);
  const snapshotItem: ICampaignGrantDeliveryItem = {
    deliverySequence: ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET,
    event: {
      type: 'CampaignSnapshotPublished',
      campaignId,
      ts,
      authorPlayerId,
      scope: 'campaign',
      payload: { state, revision: projectorHead },
    },
  };
  return {
    state,
    replicaItems: [
      snapshotItem,
      ...offsetProjectorItemsForReplica(projectedItems),
    ],
    projectorHead,
  };
}

/**
 * Reads a room-code guest replica stream: the delivery fold, with the
 * committed rules of the latest snapshot in the guest's own order. The
 * hydration snapshot at sequence 1 stands at the projector head its
 * `revision` names, so the history rows it covers (an admitted genesis
 * re-folded after it) cannot replace the rules it carries; a snapshot row
 * delivered after that head still can. A stream whose first row is not a
 * hydration snapshot with a head is the plain fold.
 *
 * `committedRules` is the latest rules fact standing for these rows (the
 * store passes it): its rules hold, chained through any snapshot row stored
 * after the row it names. It decides with or without a hydration head, so a
 * replica written before these facts reads current rules once a rejoin
 * records one.
 */
export function foldRoomCodeGuestReplica(
  campaignId: string,
  items: readonly ICampaignGrantDeliveryItem[],
  committedRules?: ICampaignReplicaCommittedRules,
): ICampaignAuthoritativeState {
  const folded = foldCampaignGrantDeliveryItems(campaignId, items);
  if (committedRules !== undefined) {
    const later = items.filter(function (item) {
      return (
        item.deliverySequence > committedRules.throughDeliverySequence &&
        item.event.type === 'CampaignSnapshotPublished'
      );
    });
    return withCommittedHouseRules(
      folded,
      campaignCommittedHouseRules(
        later.map(campaignGrantItemToReplayEvent),
        roomCodeGuestAdmits,
        committedRules.houseRules,
      ),
      roomCodeGuestAdmits,
    );
  }
  const first = items[0];
  if (
    first === undefined ||
    first.deliverySequence !== ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET ||
    first.event.type !== 'CampaignSnapshotPublished'
  ) {
    return folded;
  }
  const head = first.event.payload.revision;
  if (typeof head !== 'number') return folded;
  const covered = head + ROOM_CODE_GUEST_REPLICA_SEQUENCE_OFFSET;
  const ruled = items.filter(function (item) {
    return (
      item === first ||
      (item.deliverySequence > covered &&
        item.event.type === 'CampaignSnapshotPublished')
    );
  });
  return withCommittedHouseRules(
    folded,
    campaignCommittedHouseRules(
      ruled.map(campaignGrantItemToReplayEvent),
      roomCodeGuestAdmits,
    ),
    roomCodeGuestAdmits,
  );
}

/** The room-code guest grant's scope predicate. */
function roomCodeGuestAdmits(scope: ICampaignEvent['scope']): boolean {
  return grantAllowsScope({ scopes: ROOM_CODE_GUEST_GRANT_SCOPES }, scope);
}

/**
 * Client CampaignSnapshotPublished. sequence is -1 so the existing
 * guest frame handler treats it as a baseline. matchId/revision keep
 * parseCampaignCoopSnapshot satisfied without changing the client.
 */
export function roomCodeGuestClientSnapshotEvent(args: {
  readonly campaignId: string;
  readonly matchId: string;
  readonly state: ICampaignAuthoritativeState;
  readonly ts: string;
  readonly authorPlayerId: string;
  readonly revision: number;
}): ICampaignEvent<'CampaignSnapshotPublished'> {
  return freezeCampaignEvent({
    type: 'CampaignSnapshotPublished',
    sequence: -1,
    campaignId: args.campaignId,
    ts: args.ts,
    authorPlayerId: args.authorPlayerId,
    scope: 'campaign',
    payload: {
      state: args.state,
      matchId: args.matchId,
      revision: args.revision < 0 ? 0 : args.revision,
    },
  });
}
