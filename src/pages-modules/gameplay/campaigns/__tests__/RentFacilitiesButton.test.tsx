/** Renting for a contract, through the real store and the day step. */
import { fireEvent, render, screen } from '@testing-library/react';

import type { IContract } from '@/types/campaign/Mission';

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
import { MissionStatus } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { RentFacilitiesButton } from '../RentFacilitiesButton';

beforeAll(loadStarMap);

const state = () => campaignStore().getState();
const contract = () => state().campaign!.missions.get('job') as IContract;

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
  const campaign = state().campaign!;
  state().switchCampaign({
    ...campaign,
    currentDate: new Date('3025-01-31T00:00:00.000Z'),
    finances: { balance: new Money(100_000), transactions: [] },
    missions: new Map([
      [
        'job',
        createContract({
          id: 'job',
          name: 'Border Raid',
          employerId: 'Davion',
          targetId: 'Kurita',
          status: MissionStatus.ACTIVE,
        }),
      ],
    ]),
  });
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

it('rents on the mission card, paying at once and on the first of the month', () => {
  open({ useMASHTheatres: true, rentedHospitalPrice: 5000 });
  const view = render(<RentFacilitiesButton contract={contract()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Rent Facilities' }));
  expect(screen.getByRole('button', { name: 'Rent' })).toBeDisabled();
  const more = screen.getByRole('button', { name: 'More: MASH Theater' });
  fireEvent.click(more);
  fireEvent.click(more);
  expect(screen.getByText(/10,000/)).toBeInTheDocument();
  expect(screen.queryByText('Field Kitchen')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Rent' }));
  expect(contract().rentedFacilities).toEqual({ hospitalBeds: 2 });
  view.unmount();

  state().advanceDay();
  state().advanceDay();
  const rent = state().campaign!.finances.transactions.filter(
    ({ type }) => type === 'rent',
  );
  expect(rent.map(({ amount }) => amount.amount)).toEqual([10_000, 10_000]);
});

it('is not there while the campaign sets no price', () => {
  open({ useMASHTheatres: true });
  render(<RentFacilitiesButton contract={contract()} />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
