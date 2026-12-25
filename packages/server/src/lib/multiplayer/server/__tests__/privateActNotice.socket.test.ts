/**
 * After a private act of the game master a guest hears that there was one and
 * nothing about it, and still hears, without the withheld save, that the
 * public forces changed.
 */
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { ServerMessageSchema } from '@/types/multiplayer/Protocol';

import { framesOf } from './campaignGrantChannel.test-helpers';
import {
  nextFrame,
  type ObservedSocket,
  openAnnouncementFixture,
} from './coopMissionAnnouncement.harness';

type Fixture = Awaited<ReturnType<typeof openAnnouncementFixture>>;

const SECRET = 'a-private-hire';

async function actInPrivate({ entry, host }: Fixture, gm: ObservedSocket) {
  const ts = new Date().toISOString();
  const arrived = nextFrame(gm, 'FundsChanged');
  await entry.host._commitEventsForTests([
    {
      type: 'PilotHired',
      campaignId: entry.campaignId,
      ts,
      authorPlayerId: host.playerId,
      scope: 'gm',
      payload: { pilot: { pilotId: SECRET, name: SECRET }, cost: 0 },
    },
    {
      type: 'PilotHired',
      campaignId: entry.campaignId,
      ts,
      authorPlayerId: host.playerId,
      scope: 'gm',
      payload: { pilot: { pilotId: `${SECRET}-2`, name: SECRET }, cost: 0 },
    },
    {
      type: 'FundsChanged',
      campaignId: entry.campaignId,
      ts,
      authorPlayerId: host.playerId,
      scope: 'campaign',
      payload: { delta: 0, reason: 'marker', balance: 0 },
    },
  ]);
  await arrived;
}

async function save(
  { entry, host }: Fixture,
  gm: ObservedSocket,
  change: Partial<ICampaignAuthoritativeState>,
) {
  const arrived = nextFrame(gm, 'CampaignSnapshot');
  await entry.host._commitEventsForTests([
    {
      type: 'CampaignSnapshotPublished',
      campaignId: entry.campaignId,
      ts: new Date().toISOString(),
      authorPlayerId: host.playerId,
      scope: 'campaign',
      payload: { state: { ...entry.host.getState(), ...change } } as never,
    },
  ]);
  await arrived;
}

describe('notices after a private act', () => {
  let fixture: Fixture;
  beforeEach(async () => {
    fixture = await openAnnouncementFixture();
  });
  afterEach(async () => {
    await fixture.close();
  });

  it('tells the guest once that the game master acted, with no content', async () => {
    const gm = await fixture.join(undefined, fixture.host);
    const guest = await fixture.join();
    await actInPrivate(fixture, gm);

    const [notice, ...more] = framesOf(guest, 'GameMasterActed');
    expect(more).toEqual([]);
    expect(Object.keys(notice).sort()).toEqual(['kind', 'matchId', 'ts']);
    expect(notice.matchId).toBe(fixture.entry.matchId);
    expect(ServerMessageSchema.safeParse(notice).success).toBe(true);
    expect(JSON.stringify(guest.sent)).not.toContain(SECRET);
    expect(framesOf(gm, 'GameMasterActed')).toEqual([]);
  });

  it('tells the guest that a force has a new commander when the save itself is withheld', async () => {
    const gm = await fixture.join(undefined, fixture.host);
    const guest = await fixture.join();
    await actInPrivate(fixture, gm);
    const snapshots = framesOf(guest, 'CampaignSnapshot').length;

    // A save that leaves the forces alone says nothing.
    await save(fixture, gm, {});
    expect(framesOf(guest, 'CampaignForcesChanged')).toEqual([]);

    await save(fixture, gm, {
      forceCommand: { lance: { commanderId: 'ari' } },
    });
    expect(framesOf(guest, 'CampaignSnapshot')).toHaveLength(snapshots);
    const [notice, ...more] = framesOf(guest, 'CampaignForcesChanged');
    expect(more).toEqual([]);
    expect(Object.keys(notice).sort()).toEqual(['kind', 'matchId', 'ts']);
    expect(ServerMessageSchema.safeParse(notice).success).toBe(true);
    expect(JSON.stringify(guest.sent)).not.toContain(SECRET);
    expect(framesOf(gm, 'CampaignForcesChanged')).toEqual([]);
  });
});
