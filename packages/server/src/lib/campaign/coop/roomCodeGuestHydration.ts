/**
 * Room-code guest hydration helpers.
 *
 * These helpers seed the guest snapshot from the host-log genesis state
 * the shared baseline law admits to a room-code guest (a campaign-scope
 * grant: never a migration import), then fold the projector's in-scope
 * items. Since the projector applies the same law, an admitted genesis
 * also arrives among its items, and re-folding it is idempotent.
 *
 * The page's committed battle rules are public even when the baseline law
 * withheld the save that committed them, so the join puts the grant's view
 * (`campaignGrantPageView`) over the state composed here.
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { campaignGrantItemToReplayEvent } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { grantAllowsScope } from '@/lib/campaign/grants/campaignGrantGuards';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { campaignViewerVisibleEvents } from '@/lib/campaign/sync/campaignViewerProjection';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { ROOM_CODE_GUEST_GRANT_SCOPES } from './resolveOrIssueRoomCodeGuestGrant';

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
