import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { makeRosterPilot } from '../../processors/__tests__/campaignDays.test-helpers';
import { passBirthdays } from '../aging';

const person = (traits?: ICampaignRosterEntry['traits']) =>
  makeRosterPilot('p1', { traits });

describe('passBirthdays', () => {
  it('changes nothing on an ordinary birthday', () => {
    expect(passBirthdays(person(), 61, 70, true)).toEqual({
      patch: {},
      news: [],
    });
  });

  it('does not repeat a flaw somebody already has', () => {
    const flawed = person({ glassJaw: true, slowLearner: true });
    expect(passBirthdays(flawed, 60, 71, true)).toEqual({
      patch: {},
      news: [],
    });
  });

  it('applies every milestone that was skipped, in order', () => {
    const { patch, news } = passBirthdays(
      person({ toughness: true }),
      60,
      71,
      true,
    );
    expect(patch.traits).toEqual({
      toughness: false,
      slowLearner: true,
    });
    expect(news).toHaveLength(2);
  });
});
