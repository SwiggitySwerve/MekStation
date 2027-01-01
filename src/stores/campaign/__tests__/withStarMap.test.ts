/**
 * The star map is a download of its own. An action that needs it before it is
 * there fetches it first, and changes nothing when it cannot be fetched.
 */
import { toast } from '@/components/shared/Toast';
import { isStarMapLoaded } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';

import { createCampaignStore } from '../useCampaignStore';
import { daysNeedStarMap } from '../withStarMap';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

let isOffline = false;
/** While set, the map counts as absent and arrives when this settles. */
let slow: Promise<void> | undefined;
jest.mock('@/lib/starmap/starMap', () => {
  const actual = jest.requireActual<typeof import('@/lib/starmap/starMap')>(
    '@/lib/starmap/starMap',
  );
  return {
    ...actual,
    isStarMapLoaded: () => !slow && actual.isStarMapLoaded(),
    loadStarMap: () =>
      isOffline
        ? Promise.reject(new Error('offline'))
        : (slow ?? Promise.resolve()).then(actual.loadStarMap),
  };
});

function storeWith(planetAffectsParts: boolean) {
  const store = createCampaignStore();
  const campaign = createCampaign('Gray Dawn', 'mercenary');
  store.setState({
    campaign: {
      ...campaign,
      // Not the first of a month, whose new contract offers need the map.
      currentDate: new Date('3025-01-02T00:00:00.000Z'),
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

it('does not play a day that may offer a contract battle without the map', async () => {
  isOffline = true;
  const store = storeWith(false);
  const campaign = store.getState().campaign!;
  const contract = createContract({
    id: 'contract-1',
    name: 'Tamar Raid',
    employerId: 'steiner',
    targetId: 'kurita',
    systemId: 'Tamar',
    status: MissionStatus.ACTIVE,
  });
  store.setState({
    campaign: {
      ...campaign,
      missions: new Map([[contract.id, contract]]),
      options: { ...campaign.options, useAtBScenarios: true },
    } as never,
  });
  expect(await store.getState().advanceDay()).toBeNull();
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

it('leaves alone a campaign opened while the map is fetched', async () => {
  let arrive = (): void => {};
  slow = new Promise((resolve) => {
    arrive = resolve;
  });
  const store = storeWith(true);
  const other = createCampaign('Other Company', 'mercenary');
  const advance = store.getState().advanceDay();
  store.setState({ campaign: other as never });
  arrive();
  expect(await advance).toBeNull();
  expect(store.getState().campaign).toBe(other);
  slow = undefined;
});

it('needs the map for repairs only where a system is recorded', () => {
  const campaign = createCampaign('Gray Dawn', 'mercenary');
  const day = new Date('3025-01-02T00:00:00.000Z');
  const needs = (planetAffectsRepairs: boolean, currentSystemId?: string) =>
    daysNeedStarMap(
      {
        ...campaign,
        currentSystemId,
        options: { ...campaign.options, planetAffectsRepairs },
      },
      [day],
    );
  expect(needs(true, 'colmar')).toBe(true);
  expect(needs(true)).toBe(false);
  expect(needs(false, 'colmar')).toBe(false);
});
