/**
 * Room-code guest replica reader with a committed-rules fact.
 *
 * The fact is the rules a delivered page carried at the stored row it
 * names, quiet pages included. It decides over the hydration row (with or
 * without a head), clears when it holds none, and a snapshot row stored
 * after it still decides through the single rules owner. Only the rules
 * move: every other field is the plain fold.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignReplicaCommittedRules } from '@/lib/campaign/replica/campaignReplicaTypes';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { foldRoomCodeGuestReplica } from '@/lib/campaign/coop/roomCodeGuestHydration';
import { foldCampaignGrantDeliveryItems } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

const CAMPAIGN_ID = 'campaign-room-code-rules-fact';
const TS = '2026-08-22T16:30:00.000Z';
const EPOCH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function rules(revision: number): CampaignHouseRules {
  return {
    baseId: 'mekstation',
    baseVersion: 1,
    revision,
    overrides: { rangedPenaltyPerWound: 0 },
  };
}

function fact(
  throughDeliverySequence: number,
  houseRules: CampaignHouseRules | undefined,
): ICampaignReplicaCommittedRules {
  return { deliveryEpochId: EPOCH, throughDeliverySequence, houseRules };
}

function ruled(houseRules?: CampaignHouseRules): ICampaignAuthoritativeState {
  return {
    ...createEmptyCampaignState(CAMPAIGN_ID),
    balance: 500,
    ...(houseRules === undefined ? {} : { houseRules }),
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

const HYDRATED = [
  snapshotItem(1, ruled(rules(2)), 1),
  snapshotItem(2, ruled(rules(1))),
  dayItem(3),
];

describe('foldRoomCodeGuestReplica with a committed-rules fact', () => {
  it('takes the fact over the hydration rules and moves nothing else', () => {
    const state = foldRoomCodeGuestReplica(
      CAMPAIGN_ID,
      HYDRATED,
      fact(3, rules(7)),
    );
    const { houseRules: _plain, ...rest } = foldCampaignGrantDeliveryItems(
      CAMPAIGN_ID,
      HYDRATED,
    );
    expect(state).toEqual({ ...rest, houseRules: rules(7) });
  });

  it('clears the rules when the fact holds none', () => {
    const state = foldRoomCodeGuestReplica(
      CAMPAIGN_ID,
      HYDRATED,
      fact(3, undefined),
    );
    expect('houseRules' in state).toBe(false);
    expect(state.day).toBe(6);
  });

  it('decides a stream whose hydration row names no head', () => {
    const legacy = [snapshotItem(1, ruled(rules(2))), dayItem(2)];
    expect(
      foldRoomCodeGuestReplica(CAMPAIGN_ID, legacy, fact(2, rules(8)))
        .houseRules,
    ).toEqual(rules(8));
  });

  it('lets a snapshot stored after the fact decide, but not one before it', () => {
    const items = [...HYDRATED, snapshotItem(4, ruled(rules(9)))];
    expect(
      foldRoomCodeGuestReplica(CAMPAIGN_ID, items, fact(3, rules(7)))
        .houseRules,
    ).toEqual(rules(9));
    expect(
      foldRoomCodeGuestReplica(CAMPAIGN_ID, items, fact(4, rules(7)))
        .houseRules,
    ).toEqual(rules(7));
  });

  it('is the earlier reader without a fact', () => {
    expect(foldRoomCodeGuestReplica(CAMPAIGN_ID, HYDRATED, undefined)).toEqual(
      foldRoomCodeGuestReplica(CAMPAIGN_ID, HYDRATED),
    );
    expect(foldRoomCodeGuestReplica(CAMPAIGN_ID, HYDRATED).houseRules).toEqual(
      rules(2),
    );
  });
});
