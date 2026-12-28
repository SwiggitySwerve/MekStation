/** autoAwardsProcessor — award grants must reach the vault. */

import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  jest,
} from '@jest/globals';

import {
  AutoAwardCategory,
  createDefaultAutoAwardConfig,
} from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import {
  createAutoAwardsProcessor,
  persistDayAwardGrants,
} from '../autoAwardsProcessor';
import {
  clearStores,
  createTestCampaign,
  FIRST_OF_MONTH,
  PILOT_ID,
  seedStores,
} from './autoAwardsProcessor.test-helpers';

const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

let saves: jest.Mock<(pilotId: string) => Promise<boolean>>;

beforeEach(() => {
  saves = jest.fn(() => Promise.resolve(true));
  usePilotStore.setState({ savePilotAwards: saves });
});

afterEach(() => {
  clearStores();
});

// ----------------------------------------------------------------------------
// Tests
// ----------------------------------------------------------------------------

describe('autoAwardsProcessor — gating', () => {
  it('returns no events on a non-first-of-month tick', () => {
    seedStores({ campaignKills: 100 });
    const campaign = createTestCampaign({
      currentDate: new Date('3025-06-15T00:00:00Z'),
    });

    const result = autoAwardsProcessor.process(
      campaign,
      new Date('3025-06-15T00:00:00Z'),
    );

    expect(result.events).toEqual([]);
    expect(result.campaign).toBe(campaign);
    expect(usePilotStore.getState().pilots[0].awards ?? []).toEqual([]);
  });
});

describe('autoAwardsProcessor — vault persistence', () => {
  it('emits IDayEvent with type=award_granted whose data.awardId matches the persisted IPilotAward', () => {
    seedStores({ campaignKills: 10 });
    const campaign = createTestCampaign();

    const result = autoAwardsProcessor.process(campaign, FIRST_OF_MONTH);

    const eventAwardIds = new Set(
      result.events
        .filter((e) => e.type === 'award_granted')
        .map((e) => (e.data as { awardId: string }).awardId),
    );
    const persistedAwardIds = new Set(
      (usePilotStore.getState().pilots[0].awards ?? []).map((a) => a.awardId),
    );

    expect(eventAwardIds.size).toBeGreaterThan(0);
    expect(persistedAwardIds).toEqual(eventAwardIds);
  });

  it('persists IPilotAward with shape derived from IAwardGrantEvent (awardId, earnedAt, context.campaignId, timesEarned)', () => {
    seedStores({ campaignKills: 1 });
    const campaign = createTestCampaign({ id: 'campaign-shape-check' });

    autoAwardsProcessor.process(campaign, FIRST_OF_MONTH);

    const awards = usePilotStore.getState().pilots[0].awards ?? [];
    expect(awards.length).toBeGreaterThan(0);

    for (const award of awards) {
      expect(typeof award.awardId).toBe('string');
      expect(award.awardId).not.toBe('');
      // earnedAt is stamped from checkerContext.currentDate (campaign.currentDate).
      expect(award.earnedAt).toBe(FIRST_OF_MONTH.toISOString());
      expect(award.context.campaignId).toBe('campaign-shape-check');
      expect(award.timesEarned).toBe(1);
    }
  });

  it('skips silently when the engine returns no events (no setState, no save)', () => {
    // Brand-new pilot: 0 kills, 0 missions, hired today → nothing qualifies.
    seedStores({
      campaignKills: 0,
      campaignMissions: 0,
      hireDate: FIRST_OF_MONTH,
    });
    const campaign = createTestCampaign();

    const before = usePilotStore.getState().pilots[0];
    const result = autoAwardsProcessor.process(campaign, FIRST_OF_MONTH);

    expect(result.events).toEqual([]);
    expect(usePilotStore.getState().pilots[0]).toBe(before);
    expect(saves).not.toHaveBeenCalled();
  });

  it('saves nothing from inside the day pipeline (T6)', () => {
    seedStores({ campaignKills: 10 });
    const campaign = createTestCampaign();

    const result = autoAwardsProcessor.process(campaign, FIRST_OF_MONTH);

    expect(result.events.length).toBeGreaterThan(0);
    expect(saves).not.toHaveBeenCalled();
  });

  it('persistDayAwardGrants saves each granted pilot once (T6)', () => {
    seedStores({ campaignKills: 10 });
    const campaign = createTestCampaign();
    const result = autoAwardsProcessor.process(campaign, FIRST_OF_MONTH);

    persistDayAwardGrants(result.events, campaignDayStores);

    // One save per pilot, however many awards the pilot earned.
    expect(saves.mock.calls).toEqual([[PILOT_ID]]);
  });

  it('only enabled categories are evaluated', () => {
    seedStores({ campaignKills: 10 });
    const baseConfig = createDefaultAutoAwardConfig();
    const campaign = createTestCampaign({
      options: {
        ...createDefaultCampaignOptions(),
        automaticAwards: true,
        autoAwardConfig: {
          ...baseConfig,
          enabledCategories: {
            ...baseConfig.enabledCategories,
            [AutoAwardCategory.KILL]: false,
          },
        },
      },
    });

    const result = autoAwardsProcessor.process(campaign, FIRST_OF_MONTH);

    const killEvents = result.events.filter(
      (e) =>
        e.type === 'award_granted' &&
        (e.data as { category: AutoAwardCategory }).category ===
          AutoAwardCategory.KILL,
    );
    expect(killEvents).toEqual([]);
  });
});
