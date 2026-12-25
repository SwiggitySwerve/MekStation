/**
 * S1b local-storage seam through the real campaign stores (matrix rows H, I):
 * a campaign holding a contract above the reader level never reaches the keys
 * older code reads, and this build still gets it back after a reload.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import {
  LIFECYCLE_SLOT_SUFFIX,
  getOutdatedTabNotices,
  resetOutdatedTabNotices,
} from '@/lib/campaign/persistence/lifecycleStorage';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';

import { createCampaignStore } from '../useCampaignStore';
import { serializeCampaign } from '../useCampaignStore.persistence';
import { createMissionsStore } from '../useMissionsStore';

const NEWER_ID = 'contract-newer';

function withNewerContract(campaign: ICampaign): ICampaign {
  const contract = {
    ...stagedContract(),
    id: NEWER_ID,
    lifecycleRulesVersion: LIFECYCLE_RULES_READER_MAX + 1,
  };
  return {
    ...campaign,
    missions: new Map([...campaign.missions, [NEWER_ID, contract]]),
  } as ICampaign;
}

function everyOldKeyValue(): string {
  return Object.keys(localStorage)
    .filter((key) => !key.endsWith(LIFECYCLE_SLOT_SUFFIX))
    .map((key) => localStorage.getItem(key) ?? '')
    .join('\n');
}

describe('campaign stores over the lifecycle seam', () => {
  beforeEach(() => {
    localStorage.clear();
    resetOutdatedTabNotices();
  });

  it('a campaign with a contract under newer rules leaves no contract field under the keys older code reads', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Seam Campaign', 'mercenary');
    const campaign = store.getState().campaign as ICampaign;
    store.setState({ campaign: withNewerContract(campaign) });

    expect(everyOldKeyValue()).not.toContain('lifecycleRulesVersion');
    expect(everyOldKeyValue()).not.toContain(NEWER_ID);
    expect(
      localStorage.getItem(`campaign-store${LIFECYCLE_SLOT_SUFFIX}`),
    ).toContain('lifecycleRulesVersion');
  });

  it('a reload recovers the campaign and its contract under newer rules from the slot', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Seam Campaign', 'mercenary');
    const campaign = store.getState().campaign as ICampaign;
    store.setState({ campaign: withNewerContract(campaign) });

    const reloaded = createCampaignStore().getState().campaign;
    expect(reloaded?.id).toBe(campaign.id);
    const contract = reloaded?.missions.get(NEWER_ID) as unknown as {
      lifecycleRulesVersion?: number;
    };
    expect(contract?.lifecycleRulesVersion).toBe(
      LIFECYCLE_RULES_READER_MAX + 1,
    );
    expect(getOutdatedTabNotices()).toEqual([]);
  });

  it('an older tab that overwrites the tombstone loses to the slot, and the user is told', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Seam Campaign', 'mercenary');
    const campaign = store.getState().campaign as ICampaign;
    store.setState({ campaign: withNewerContract(campaign) });

    // The older tab hydrated an empty store, then wrote this campaign back
    // without the contract (what its processors would have produced).
    localStorage.setItem(
      'campaign-store',
      JSON.stringify({
        state: {
          campaign: serializeCampaign(campaign, [], [], {}),
          activityLog: [],
          cachedCampaignKey: null,
        },
        version: 0,
      }),
    );
    const reloaded = createCampaignStore().getState().campaign;
    expect(reloaded?.missions.has(NEWER_ID)).toBe(true);
    expect(getOutdatedTabNotices()).toEqual([
      { campaignId: campaign.id, campaignName: 'Seam Campaign' },
    ]);
  });

  it('the missions store protects missions-<id> and reloads from its slot', () => {
    const campaignId = 'c-missions';
    const first = createMissionsStore(campaignId);
    const contract = {
      ...stagedContract(),
      id: NEWER_ID,
      lifecycleRulesVersion: LIFECYCLE_RULES_READER_MAX + 1,
    };
    first.getState().addMission(contract);
    expect(localStorage.getItem(`missions-${campaignId}`)).not.toContain(
      NEWER_ID,
    );

    const second = createMissionsStore(campaignId);
    expect(second.getState().missions.has(NEWER_ID)).toBe(true);
  });

  it('a legacy campaign writes only the old keys, with no marker and no slot', () => {
    const store = createCampaignStore();
    store.getState().createCampaign('Legacy Campaign', 'mercenary');
    expect(
      Object.keys(localStorage).filter((k) => k.endsWith('.lifecycle')),
    ).toEqual([]);
    const written = JSON.parse(localStorage.getItem('campaign-store') ?? '{}');
    expect(Object.keys(written).sort()).toEqual(['state', 'version']);
  });
});
