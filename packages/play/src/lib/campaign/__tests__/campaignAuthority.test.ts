import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { canUseCampaignGmControls } from '../campaignAuthority';

describe('campaignAuthority', () => {
  it('treats single-player campaigns as local GM-owned campaigns', () => {
    expect(canUseCampaignGmControls()).toBe(true);
  });

  it('treats co-op hosts as GM-authorized viewers', () => {
    expect(
      canUseCampaignGmControls(createHostCoopSession('HOST1', 'match-host')),
    ).toBe(true);
  });

  it('treats co-op guests as player mirrors', () => {
    expect(
      canUseCampaignGmControls(createGuestCoopSession('match-host', 'GUEST1')),
    ).toBe(false);
  });
});
