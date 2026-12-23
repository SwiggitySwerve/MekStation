/** @spec openspec/specs/coop-campaign-sync/spec.md */
import { sharedCampaignRules } from '@/lib/campaign/authority/sharedCampaignRules';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';

import {
  nextFrame,
  openAnnouncementFixture,
} from './coopMissionAnnouncement.harness';

it('applies SetHouseRules only from a verified host socket and publishes a saved snapshot to both seats', async () => {
  const fixture = await openAnnouncementFixture({ pendingRules: true });
  try {
    const { entry, host, guest } = fixture;
    const gm = await fixture.join(undefined, host);
    const player = await fixture.join();
    const { editHead } = await sharedCampaignRules(entry, host.playerId, {
      kind: 'ReviewHouseRules',
    });
    const selection = {
      ...DEFAULT_HOUSE_RULES_DRAFT,
      overrides: { hullDownCover: 'stack' },
    };
    const frame = {
      kind: 'CampaignHostIntent',
      matchId: entry.matchId,
      playerId: host.playerId,
      ts: new Date().toISOString(),
      intent: {
        kind: 'SetHouseRules',
        campaignId: entry.campaignId,
        intentId: 'rules-frame',
        payload: { expected: editHead, selection },
      },
    };
    const denied = nextFrame(player, 'Error');
    player.inbound({ ...frame, playerId: guest.playerId });
    expect(await denied).toMatchObject([{ code: 'AUTH_REJECTED' }]);
    expect(entry.host.getState().houseRules).toBeUndefined();
    const unrelated = nextFrame(gm, 'Error');
    gm.inbound({
      ...frame,
      intent: { ...frame.intent, campaignId: 'another-campaign' },
    });
    expect(await unrelated).toMatchObject([{ code: 'INVALID_INTENT' }]);
    expect(entry.host.getState().houseRules).toBeUndefined();
    const published = Promise.all([
      nextFrame(gm, 'CampaignSnapshot'),
      nextFrame(player, 'CampaignSnapshot'),
    ]);
    gm.inbound(frame);
    for (const [message] of await published) {
      expect(JSON.stringify(message)).toContain('"hullDownCover":"stack"');
      expect(JSON.stringify(message)).not.toMatch(
        /wireToken|editHead|offerId|rules-frame/,
      );
    }
    expect(entry.host.getState().houseRules).toEqual({
      ...selection,
      revision: 1,
    });
    const stale = nextFrame(gm, 'Error');
    gm.inbound({
      ...frame,
      intent: { ...frame.intent, intentId: 'stale-command' },
    });
    expect(await stale).toMatchObject([
      { code: 'INVALID_INTENT', intentId: 'stale-command' },
    ]);
    expect(entry.host.getState().houseRules).toEqual({
      ...selection,
      revision: 1,
    });
  } finally {
    await fixture.close();
  }
});
