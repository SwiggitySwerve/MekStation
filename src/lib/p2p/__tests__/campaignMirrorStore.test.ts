import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

const CAMPAIGN_ID = 'campaign-mirror';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';

function snapshotEvent(
  sequence: number,
  balance: number,
  revision?: number,
): ICampaignEvent {
  return {
    type: 'CampaignSnapshotPublished',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: '3025-01-01T00:00:00.000Z',
    authorPlayerId: 'host',
    scope: 'campaign',
    payload: {
      state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance },
      revision,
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
  it('adopts a framing baseline at the revision it includes, over an older fold', () => {
    const store = useCampaignMirrorStore.getState();
    store.applySnapshot(snapshotEvent(-1, 20, 14));
    expect(store.applySnapshot(snapshotEvent(-1, 5, 13))).toBeNull();
    expect(store.applySnapshot(snapshotEvent(-1, 74, 74))).toMatchObject({
      state: { balance: 74 },
      lastSequence: 74,
    });
    expect(store.applyEvent(dayEvent(74, 9))).toBeNull();
    expect(store.applyEvent(dayEvent(75, 9))?.lastSequence).toBe(75);
  });

  it.each([5, 4, 0])(
    'replaces a mirror at revision 5 with revision %i only for a verified opening of the same campaign',
    (revision) => {
      const store = useCampaignMirrorStore.getState();
      store.applySnapshot(snapshotEvent(-1, 20, 5));
      const opening = snapshotEvent(-1, 30, revision);
      expect(store.applySnapshot(opening)).toBeNull();
      expect(
        store.applySnapshot({ ...opening, campaignId: 'foreign' }, true),
      ).toBeNull();
      expect(store.applySnapshot(opening, true)).toMatchObject({
        state: { balance: 30 },
        lastSequence: revision,
      });
      expect(store.applyEvent(dayEvent(revision, 9))).toBeNull();
      expect(store.applyEvent(dayEvent(revision + 1, 9))?.state?.day).toBe(9);
    },
  );

  it('returns the installed shared fold, including a visible no-op', () => {
    const store = useCampaignMirrorStore.getState();
    const baseline = store.applySnapshot(snapshotEvent(-1, 20, 0));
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
    store.applySnapshot(snapshotEvent(5, 20));
    const before = useCampaignMirrorStore.getState().campaign;
    expect(store.applySnapshot(snapshotEvent(4, 10))).toBeNull();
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
  function mirroringStore() {
    const store = useCampaignMirrorStore.getState();
    store.beginMirror(
      { hostPeerId: HOST_PEER, guestPeerId: GUEST_PEER },
      GUEST_PEER,
    );
    return store;
  }

  it('applySnapshot seeds the mirror from a baseline', () => {
    const store = mirroringStore();
    store.applySnapshot(snapshotEvent(-1, 800_000));
    expect(useCampaignMirrorStore.getState().campaign?.balance).toBe(800_000);
  });

  it('a host-broadcast CampaignDayAdvanced event advances the mirror', () => {
    const store = mirroringStore();
    store.applySnapshot(snapshotEvent(-1, 0));
    store.applyEvent(dayEvent(0, 1));
    store.applyEvent(dayEvent(1, 2));
    expect(useCampaignMirrorStore.getState().campaign?.day).toBe(2);
    expect(useCampaignMirrorStore.getState().lastSequence).toBe(1);
  });

  it('ignores an out-of-order / duplicate event', () => {
    const store = mirroringStore();
    store.applySnapshot(snapshotEvent(-1, 0));
    store.applyEvent(dayEvent(0, 1));
    // Re-applying sequence 0 (a reconnect-race duplicate) is dropped.
    store.applyEvent(dayEvent(0, 99));
    expect(useCampaignMirrorStore.getState().campaign?.day).toBe(1);
  });
});
