/** Renting a repair bay, through the real store, the day step and a reload. */
import { fireEvent, render, screen } from '@testing-library/react';

import { repairSite } from '@/lib/campaign/maintenance/repairSite';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { applyPreset } from '@/lib/campaign/presetService';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { loadStarMap } from '@/lib/starmap/starMap';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Money } from '@/types/campaign/Money';

import { RentBaysButton } from '../RentBaysButton';

const units = [
  { unitId: 'atlas', unitName: 'Atlas AS7-D' },
  { unitId: 'wolf', unitName: 'Timber Wolf Prime' },
];
const state = () => campaignStore().getState();

function open(options: object): void {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
  registerBuiltinProcessors(campaignDayStores);
  state().createCampaign('Gray Dawn', 'mercenary', {
    ...applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
    payForSalaries: false,
    payForMaintenance: false,
    useRoleBasedSalaries: false,
    useTurnover: false,
    useRandomEvents: false,
    ...options,
  });
  state().switchCampaign({
    ...state().campaign!,
    // A Saturday.
    currentDate: new Date('3025-06-18T00:00:00.000Z'),
    finances: { balance: new Money(100_000), transactions: [] },
  });
}

beforeAll(loadStarMap);
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

it('rents for one unit, pays now and on Monday, and survives a reload', () => {
  open({ rentedRepairBayPrice: 500 });
  render(<RentBaysButton units={units} />);
  fireEvent.click(screen.getByRole('button', { name: 'Rent Repair Bays' }));
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  fireEvent.change(
    screen.getByRole('combobox', { name: 'Repair Bay for Atlas AS7-D' }),
    { target: { value: 'factory' } },
  );
  expect(screen.getAllByText(/^10,000/)).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  for (let day = 0; day < 3; day++) state().advanceDay();
  const campaign = state().campaign!;
  expect(
    campaign.finances.transactions
      .filter(({ type }) => type === 'rent')
      .map(({ amount }) => amount.amount),
  ).toEqual([10_000, 10_000]);
  const loaded = deserializeCampaignBody(
    JSON.parse(JSON.stringify(serializeCampaign(campaign))),
  );
  expect(
    units.map(({ unitId }) => repairSite(loaded, unitId).modifier),
  ).toEqual([-4, 0]);
});

it('is not there while the campaign sets no price', () => {
  open({});
  render(<RentBaysButton units={units} />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
