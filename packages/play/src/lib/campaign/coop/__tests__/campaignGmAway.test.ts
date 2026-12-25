import type { ICampaignSyncTransport } from '../campaignSyncTransport';

import {
  subscribeCampaignGmAway,
  trackCampaignGmAway,
} from '../campaignGmAway';

it('knows an absence announced before any page listened, and hears the return', () => {
  let say: Parameters<ICampaignSyncTransport['onFrame']>[0] = () => undefined;
  const transport = {
    onFrame: (handler) => {
      say = handler;
      return () => undefined;
    },
  } as ICampaignSyncTransport;
  const frame = { matchId: 'match', ts: '2026-12-25T00:00:00.000Z' };
  trackCampaignGmAway(transport);
  say({
    kind: 'MatchPaused',
    ...frame,
    reason: 'gm-absent',
    pendingSlots: [],
  });

  const heard: boolean[] = [];
  const stop = subscribeCampaignGmAway(transport, (away) => heard.push(away));
  say({ kind: 'MatchResumed', ...frame });
  stop();
  say({
    kind: 'MatchPaused',
    ...frame,
    reason: 'gm-absent',
    pendingSlots: [],
  });
  expect(heard).toEqual([true, false]);
});
