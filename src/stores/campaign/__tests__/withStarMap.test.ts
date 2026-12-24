/**
 * The star map is a download of its own. An action that needs it before it is
 * there fetches it first, and changes nothing when it cannot be fetched.
 */
import { toast } from '@/components/shared/Toast';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';

import { createCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

let isOffline = false;
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    loadStarMap: () =>
      isOffline ? Promise.reject(new Error('offline')) : actual.loadStarMap(),
  };
});

function storeWith(planetAffectsParts: boolean) {
  const store = createCampaignStore();
  const campaign = createCampaign('Gray Dawn', 'mercenary');
  store.setState({
    campaign: {
      ...campaign,
      currentDate: new Date('3025-01-01T00:00:00.000Z'),
      options: { ...campaign.options, planetAffectsParts },
    } as never,
  });
  return store;
}

it('leaves the company where it is when the map cannot be fetched', async () => {
  isOffline = true;
  const store = storeWith(true);
  const before = store.getState().campaign;
  expect(await store.getState().travelToSystem('dieron')).toBe(false);
  expect(await store.getState().advanceDay()).toBeNull();
  expect(store.getState().campaign).toBe(before);
  expect(store.getState().dayAdvanceInFlight).toBe(false);
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('could not be loaded'),
    }),
  );
  isOffline = false;
});

it('advances a day without the map when no rule needs it', async () => {
  const store = storeWith(false);
  expect(await store.getState().advanceDay()).not.toBeNull();
  expect(isStarMapLoaded()).toBe(false);
});

it('fetches the map for a day whose parts search looks at the planet', async () => {
  const store = storeWith(true);
  expect(await store.getState().advanceDay()).not.toBeNull();
  expect(isStarMapLoaded()).toBe(true);
});
