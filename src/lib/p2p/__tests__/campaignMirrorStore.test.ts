/**
 * Tests for the guest campaign mirror store (CO1, task 4.5).
 *
 * Covers: a host-broadcast event advances the mirror, and a stale,
 * malformed or foreign one does not.
 */

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

const CAMPAIGN_ID = 'campaign-mirror';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';

function snapshotEvent(sequence: number, balance: number): ICampaignEvent {
  return {
    type: 'CampaignSnapshotPublished',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '3025-01-01T00:00:00.000Z',
    authorPlayerId: 'host',
    scope: 'campaign',
    payload: {
      state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance },
    },
  };
}

function dayEvent(sequence: number, newDay: number): ICampaignEvent {
  return {
    type: 'CampaignDayAdvanced',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '3025-01-01T00:00:00.000Z',
    authorPlayerId: 'host',
    scope: 'campaign',
    payload: { newDay },
  };
}

beforeEach(() => {
  useCampaignMirrorStore.getState().reset();
});

describe('the fold each apply returns', () => {
  it('returns the installed shared fold, including a visible no-op', () => {
    const store = useCampaignMirrorStore.getState();
    const baseline = store.applySnapshot(snapshotEvent(-1, 20), 0);
    expect(baseline).toEqual({
      state: useCampaignMirrorStore.getState().campaign,
      lastSequence: 0,
    });
    const applied = store.applyEvent(dayEvent(1, 0));
    expect(applied).toEqual({
      state: useCampaignMirrorStore.getState().campaign,
      lastSequence: 1,
    });
    expect(store.applyEvent(dayEvent(1, 0))).toBeNull();
  });

  it('refuses malformed, stale and foreign frames without changing the accepted state', () => {
    const store = useCampaignMirrorStore.getState();
    store.applySnapshot(snapshotEvent(5, 20), 5);
    const before = useCampaignMirrorStore.getState().campaign;
    expect(store.applySnapshot(snapshotEvent(4, 10), 4)).toBeNull();
    expect(
      store.applySnapshot({ ...snapshotEvent(6, 10), campaignId: 'foreign' }),
    ).toBeNull();
    expect(
      store.applySnapshot({
        ...snapshotEvent(6, 10),
        payload: { state: null },
      } as unknown as ICampaignEvent),
    ).toBeNull();
    expect(
      store.applyEvent({ ...dayEvent(6, 1), campaignId: 'foreign' }),
    ).toBeNull();
    expect(useCampaignMirrorStore.getState().campaign).toBe(before);
  });
});

describe('useCampaignMirrorStore — host broadcast advances the mirror', () => {
  it('applySnapshot seeds the mirror from a baseline', () => {
    const store = useCampaignMirrorStore.getState();
    store.beginMirror(
      { hostPeerId: HOST_PEER, guestPeerId: GUEST_PEER },
      GUEST_PEER,
    );
    store.applySnapshot(snapshotEvent(-1, 800_000));
    expect(useCampaignMirrorStore.getState().campaign?.balance).toBe(800_000);
  });

  it('a host-broadcast CampaignDayAdvanced event advances the mirror', () => {
    const store = useCampaignMirrorStore.getState();
    store.beginMirror(
      { hostPeerId: HOST_PEER, guestPeerId: GUEST_PEER },
      GUEST_PEER,
    );
    store.applySnapshot(snapshotEvent(-1, 0));
    store.applyEvent(dayEvent(0, 1));
    store.applyEvent(dayEvent(1, 2));
    expect(useCampaignMirrorStore.getState().campaign?.day).toBe(2);
    expect(useCampaignMirrorStore.getState().lastSequence).toBe(1);
  });

  it('ignores an out-of-order / duplicate event', () => {
    const store = useCampaignMirrorStore.getState();
    store.beginMirror(
      { hostPeerId: HOST_PEER, guestPeerId: GUEST_PEER },
      GUEST_PEER,
    );
    store.applySnapshot(snapshotEvent(-1, 0));
    store.applyEvent(dayEvent(0, 1));
    // Re-applying sequence 0 (a reconnect-race duplicate) is dropped.
    store.applyEvent(dayEvent(0, 99));
    expect(useCampaignMirrorStore.getState().campaign?.day).toBe(1);
  });

  it('pause freezes the session (host disconnect)', () => {
    const store = useCampaignMirrorStore.getState();
    store.beginMirror(
      { hostPeerId: HOST_PEER, guestPeerId: GUEST_PEER },
      GUEST_PEER,
    );
    store.applySnapshot(snapshotEvent(-1, 0));
    store.pause();
    expect(useCampaignMirrorStore.getState().paused).toBe(true);
  });
});
