/**
 * Room-code guest replica reader keeps public committed rules.
 *
 * The hydration snapshot at replica sequence 1 is the grant's view at the
 * projector head its `revision` names; the history rows after it re-fold
 * that same history, an admitted genesis included. The reader must keep the
 * hydration rules over those rows, let a snapshot delivered after that head
 * decide, and leave a stream without a hydration head to the plain fold.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import {
  buildRoomCodeGuestHydration,
  foldRoomCodeGuestReplica,
} from '@/lib/campaign/coop/roomCodeGuestHydration';
import { foldCampaignGrantDeliveryItems } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

const CAMPAIGN_ID = 'campaign-room-code-rules';
const TS = '2026-08-22T16:30:00.000Z';

function rules(revision: number): CampaignHouseRules {
  return {
    baseId: 'mekstation',
    baseVersion: 1,
    revision,
    overrides: { rangedPenaltyPerWound: 0 },
  };
}

function ruled(houseRules?: unknown): ICampaignAuthoritativeState {
  return {
    ...createEmptyCampaignState(CAMPAIGN_ID),
    balance: 500,
    ...(houseRules === undefined
      ? {}
      : { houseRules: houseRules as CampaignHouseRules }),
  };
}

function snapshotItem(
  deliverySequence: number,
  state: ICampaignAuthoritativeState,
  revision?: number,
): ICampaignGrantDeliveryItem {
  return {
    deliverySequence,
    event: {
      type: 'CampaignSnapshotPublished',
      campaignId: CAMPAIGN_ID,
      ts: TS,
      authorPlayerId: 'pid_host',
      scope: 'campaign',
      payload: revision === undefined ? { state } : { state, revision },
    },
  };
}

function dayItem(deliverySequence: number): ICampaignGrantDeliveryItem {
  return {
    deliverySequence,
    event: {
      type: 'CampaignDayAdvanced',
      campaignId: CAMPAIGN_ID,
      ts: TS,
      authorPlayerId: 'pid_host',
      scope: 'campaign',
      payload: { newDay: 6 },
    },
  };
}

describe('foldRoomCodeGuestReplica', () => {
  it('keeps the hydration rules over the history row it covers', () => {
    // Head 1: replica row 2 is projector item 1, the admitted genesis.
    const state = foldRoomCodeGuestReplica(CAMPAIGN_ID, [
      snapshotItem(1, ruled(rules(2)), 1),
      snapshotItem(2, ruled(rules(1))),
      dayItem(3),
    ]);
    expect(state.houseRules).toEqual(rules(2));
    expect(state.day).toBe(6);
  });

  it('lets a snapshot delivered after the hydration head decide', () => {
    const state = foldRoomCodeGuestReplica(CAMPAIGN_ID, [
      snapshotItem(1, ruled(rules(2)), 1),
      snapshotItem(2, ruled(rules(1))),
      snapshotItem(3, ruled(rules(3))),
    ]);
    expect(state.houseRules).toEqual(rules(3));
  });

  it('keeps an uncommitted later selection private', () => {
    const { revision: _draft, ...draft } = rules(3);
    const state = foldRoomCodeGuestReplica(CAMPAIGN_ID, [
      snapshotItem(1, ruled(rules(2)), 1),
      snapshotItem(2, ruled(rules(1))),
      snapshotItem(3, ruled(draft)),
    ]);
    expect('houseRules' in state).toBe(false);
  });

  it('keeps a hydration view without rules over a ruled history row', () => {
    const state = foldRoomCodeGuestReplica(CAMPAIGN_ID, [
      snapshotItem(1, ruled(), 1),
      snapshotItem(2, ruled(rules(1))),
    ]);
    expect('houseRules' in state).toBe(false);
  });

  it('is the plain fold for a stream without a hydration head', () => {
    const items = [
      snapshotItem(1, ruled(rules(2))),
      snapshotItem(2, ruled(rules(1))),
      dayItem(3),
    ];
    expect(foldRoomCodeGuestReplica(CAMPAIGN_ID, items)).toEqual(
      foldCampaignGrantDeliveryItems(CAMPAIGN_ID, items),
    );
  });

  it('reads back the hydration it builds, rules and all', () => {
    const genesis = snapshotItem(0, ruled(rules(1))).event;
    const hydration = buildRoomCodeGuestHydration(
      CAMPAIGN_ID,
      [{ ...genesis, sequence: 0 }],
      [{ ...snapshotItem(1, ruled(rules(1))) }, dayItem(2)],
      'epoch-a',
      TS,
      'pid_host',
      (state) => ({ ...state, houseRules: rules(4) }),
    );
    expect(hydration.state.houseRules).toEqual(rules(4));
    expect(hydration.replicaItems[0]?.event.payload).toEqual({
      state: hydration.state,
      revision: 2,
    });
    expect(
      foldRoomCodeGuestReplica(CAMPAIGN_ID, hydration.replicaItems),
    ).toEqual(hydration.state);
  });
});
