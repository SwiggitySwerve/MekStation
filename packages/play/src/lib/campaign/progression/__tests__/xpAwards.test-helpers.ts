import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';

import { vaultPilot } from '../../processors/__tests__/planBattleOutcome.scenarios';
import { makeRosterPilot } from '../../processors/__tests__/rosterPilot.test-helpers';
import {
  awardKillXP,
  awardScenarioXP,
  awardVocationalXP,
  battleXP,
} from '../xpAwards';

function makeEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return makeRosterPilot('pilot-001', {
    pilotName: 'John Smith',
    xp: 500,
    campaignXpEarned: 1500,
    campaignMissions: 12,
    hireDate: new Date('3000-01-01'),
    ...overrides,
  });
}

function makeOptions(
  overrides: Partial<ICampaignOptions> = {},
): ICampaignOptions {
  return {
    ...createDefaultCampaignOptions(),
    scenarioXP: 1,
    killsForXP: 1,
    killXPAward: 1,
    vocationalXP: 1,
    ...overrides,
  };
}

describe('awardScenarioXP', () => {
  it('should return event with scenarioXP amount from options', () => {
    const entry = makeEntry();
    const options = makeOptions({ scenarioXP: 2 });
    const event = awardScenarioXP(entry, options);
    expect(event?.personId).toBe('pilot-001');
    expect(event?.source).toBe('scenario');
    expect(event?.amount).toBe(2);
    expect(event?.description).toBe('Scenario participation');
  });

  it('should default to 1 if scenarioXP not set', () => {
    const entry = makeEntry();
    const options = makeOptions({ scenarioXP: undefined });
    const event = awardScenarioXP(entry, options);
    expect(event?.amount).toBe(1);
  });
});

describe('awardKillXP', () => {
  it('should return null if killCount < threshold', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 2, killXPAward: 1 });
    expect(awardKillXP(entry, 1, options)).toBeNull();
  });

  it('should award floor(kills/threshold)*award at threshold', () => {
    const entry = makeEntry();
    // threshold=2, award=1, kills=2 → floor(2/2)*1 = 1
    const options = makeOptions({ killsForXP: 2, killXPAward: 1 });
    const event = awardKillXP(entry, 2, options);
    expect(event?.amount).toBe(1);
    expect(event?.source).toBe('kill');
    expect(event?.description).toBe('2 kills');
  });

  it('should calculate floor correctly: kills=5, threshold=2, award=1 → 2', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 2, killXPAward: 1 });
    const event = awardKillXP(entry, 5, options);
    expect(event?.amount).toBe(2); // floor(5/2)*1 = 2
  });

  it('should scale with killXPAward: kills=4, threshold=2, award=3 → 6', () => {
    const entry = makeEntry();
    const options = makeOptions({ killsForXP: 2, killXPAward: 3 });
    const event = awardKillXP(entry, 4, options);
    expect(event?.amount).toBe(6); // floor(4/2)*3 = 6
  });

  it('should default threshold=1 and award=1 if not set', () => {
    const entry = makeEntry();
    const options = makeOptions({
      killsForXP: undefined,
      killXPAward: undefined,
    });
    const event = awardKillXP(entry, 3, options);
    expect(event?.amount).toBe(3); // floor(3/1)*1 = 3
  });
});

// MekHQ e7adc2c6f Campaign.addKill (Campaign.java:5252-5264).
describe('kill experience over the career', () => {
  const battle = { killed: false, kills: 1 };

  it.each([
    // before, kills, needed, times
    [0, 1, 2, 0],
    [1, 1, 2, 1],
    [1, 4, 2, 2],
    [4, 1, 5, 1],
    [5, 4, 5, 0],
  ])(
    '%i kills before, %i now, %i needed: %i awards',
    (before, kills, killsForXP, times) => {
      const event = awardKillXP(
        makeEntry({ campaignKills: before }),
        kills,
        makeOptions({ killsForXP, killXPAward: 3 }),
      );
      expect(event?.amount ?? 0).toBe(times * 3);
    },
  );

  it('gives none when no number of kills is set', () => {
    expect(
      awardKillXP(makeEntry(), 3, makeOptions({ killsForXP: 0 })),
    ).toBeNull();
  });

  it('counts whichever side won', () => {
    expect(
      battleXP(
        makeEntry(),
        makeOptions({ scenarioXP: 0, killXPAward: 2 }),
        battle,
      ),
    ).toBe(2);
  });
});

describe('awardVocationalXP', () => {
  it('should return null for NPC (pilot === null)', () => {
    const entry = makeEntry();
    const options = makeOptions();
    expect(awardVocationalXP(entry, null, options)).toBeNull();
  });

  it('should return event with vocationalXP amount', () => {
    const entry = makeEntry();
    const pilot = vaultPilot('pilot-001');
    const options = makeOptions({ vocationalXP: 2 });
    const event = awardVocationalXP(entry, pilot, options);
    expect(event?.amount).toBe(2);
    expect(event?.source).toBe('vocational');
    expect(event?.description).toBe('Vocational training');
  });

  it('should default to 1 if vocationalXP not set', () => {
    const entry = makeEntry();
    const pilot = vaultPilot('pilot-001');
    const options = makeOptions({ vocationalXP: undefined });
    const event = awardVocationalXP(entry, pilot, options);
    expect(event?.amount).toBe(1);
  });
});
