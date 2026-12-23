import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import {
  makeRosterPilot,
  playDays,
  resetCampaignDays,
  rosterPilot,
} from './campaignDays.test-helpers';

const campaign = () =>
  createCampaign('Recovery Co.', 'mercenary', { useTurnover: false });

describe('pilot recovery over campaign days', () => {
  it('returns a critically wounded pilot to duty when the rest is over', () => {
    resetCampaignDays([
      makeRosterPilot('p1', {
        status: CampaignPilotStatus.Critical,
        wounds: 5,
        recoveryTime: 35,
      }),
    ]);
    const almost = playDays(campaign(), 34);
    expect(rosterPilot('p1')).toMatchObject({
      status: CampaignPilotStatus.Critical,
      wounds: 5,
      recoveryTime: 1,
    });
    playDays(almost, 1);
    expect(rosterPilot('p1')).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
    });
  });

  it('clears the wounds of a pilot who returns to duty', () => {
    resetCampaignDays([
      makeRosterPilot('p1', {
        status: CampaignPilotStatus.Wounded,
        wounds: 4,
        recoveryTime: 1,
      }),
    ]);
    playDays(campaign(), 1);
    expect(rosterPilot('p1')).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
    });
  });

  it('clears wounds an older save kept on a recovered pilot, on the next day', () => {
    resetCampaignDays([makeRosterPilot('p1', { wounds: 4 })]);
    playDays(campaign(), 1);
    expect(rosterPilot('p1')).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
    });
  });

  it.each([CampaignPilotStatus.KIA, CampaignPilotStatus.MIA])(
    'does not recover a pilot who is %s',
    (status) => {
      const pilot = makeRosterPilot('p1', { status, wounds: 6 });
      resetCampaignDays([pilot]);
      playDays(campaign(), 2);
      // Aging gives the missing a birth date; nothing else may change.
      const { birthDate, agedTo, ...after } = rosterPilot('p1');
      expect(after).toEqual(pilot);
    },
  );
});
