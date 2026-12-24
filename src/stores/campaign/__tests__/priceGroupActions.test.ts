/** Setting one cell of the loaded campaign's prices by group. */
import { changePriceCell } from '@/stores/campaign/priceGroupActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignType } from '@/types/campaign/CampaignType';

const campaign = () => campaignStore().getState().campaign!;
const options = () => campaign().options;

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  campaignStore().getState().createCampaign('Prices', CampaignType.MERCENARY);
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('sets a cell and removes it again without leaving it empty', () => {
  expect(
    changePriceCell('dropShip', 'clan', { multiplier: 3, mayBuy: false }),
  ).toEqual({ applied: true });
  expect(options().priceGroups).toEqual({
    'dropShip|clan': { multiplier: 3, mayBuy: false },
  });
  changePriceCell('dropShip', 'clan', {});
  expect(options().priceGroups).toEqual({});
  changePriceCell('energy', 'shared', { mayBuy: false });
  changePriceCell('energy', 'shared', undefined);
  expect(options().priceGroups).toEqual({});
});

it('writes a root cell to its own option', () => {
  changePriceCell('units', 'clan', { multiplier: 2 });
  changePriceCell('equipment', 'shared', { multiplier: 0.5 });
  expect(options()).toMatchObject({
    clanUnitPriceMultiplier: 2,
    commonPartPriceMultiplier: 0.5,
  });
  expect(options().priceGroups).toBeUndefined();
});

it.each([
  ['an unknown group', 'submarine', { multiplier: 2 }],
  ['a number below 0', 'mech', { multiplier: -0.1 }],
  ['a number above 100', 'mech', { multiplier: 100.1 }],
  ['no number', 'mech', { multiplier: Number.NaN }],
  ['an endless number', 'mech', { multiplier: Number.POSITIVE_INFINITY }],
  ['a buying rule on a root', 'units', { multiplier: 1, mayBuy: false }],
  ['nothing on a root', 'units', undefined],
])('refuses %s', (_why, group, cell) => {
  const before = options();
  expect(changePriceCell(group, 'clan', cell)).toMatchObject({
    applied: false,
    reason: expect.stringMatching(/\.$/),
  });
  expect(options()).toBe(before);
});

it('refuses a guest and a day that is advancing', () => {
  const before = options();
  campaignStore().setState({ dayAdvanceInFlight: true });
  expect(changePriceCell('mech', 'clan', { multiplier: 2 })).toEqual({
    applied: false,
    reason: 'Wait for the campaign clock to finish advancing.',
  });
  campaignStore().setState({
    dayAdvanceInFlight: false,
    campaign: {
      ...campaign(),
      coopSession: { ...campaign().coopSession!, mode: 'guest' },
    },
  });
  expect(changePriceCell('mech', 'clan', { multiplier: 2 })).toEqual({
    applied: false,
    reason: 'Only the host can change the options.',
  });
  expect(options()).toBe(before);
});
