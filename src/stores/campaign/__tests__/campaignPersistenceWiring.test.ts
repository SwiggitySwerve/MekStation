/**
 * Campaign persistence wiring tests (task 4.5)
 *
 * Asserts that a change to the live campaign object reference marks the
 * persistence store dirty, that a first load establishes the baseline
 * silently, and that uninstall stops the bridge.
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { registerStubCampaignStore } from './stubCampaignStore.test-helpers';

describe('campaignPersistenceWiring', () => {
  let campaign: ICampaign;

  beforeEach(() => {
    jest.useFakeTimers();
    campaign = buildPopulatedCampaign();
    useCampaignPersistenceStore.getState().reset();
  });

  afterEach(() => {
    uninstallCampaignPersistenceWiring();
    jest.useRealTimers();
  });

  it('marks the persistence store dirty when the live campaign mutates', () => {
    const store = registerStubCampaignStore(campaign);
    installCampaignPersistenceWiring();
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);

    store.getState().updateCampaign({ name: 'Renamed Company' });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  it('does not mark dirty when a campaign is first loaded from null', () => {
    const store = registerStubCampaignStore(null);
    installCampaignPersistenceWiring();

    // null -> campaign is a load, not an edit.
    store.getState().updateCampaign(campaign);
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);

    // A subsequent edit IS a mutation.
    store.getState().updateCampaign({ name: 'Edited' });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  it('is idempotent — a second install does not double-subscribe', () => {
    const store = registerStubCampaignStore(campaign);
    installCampaignPersistenceWiring();
    installCampaignPersistenceWiring();

    store.getState().updateCampaign({ name: 'Once' });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
  });

  it('uninstall stops the dirty bridge', () => {
    const store = registerStubCampaignStore(campaign);
    installCampaignPersistenceWiring();
    uninstallCampaignPersistenceWiring();
    useCampaignPersistenceStore.getState().reset();

    store.getState().updateCampaign({ name: 'After uninstall' });
    expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
  });
});
