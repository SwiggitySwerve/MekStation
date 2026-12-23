/** The prisoners card against the real campaign store. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useStore } from 'zustand';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';

import { PrisonersCard } from '../PrisonersCard';

function Connected(): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return campaign ? <PrisonersCard campaign={campaign} /> : null;
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignStore().getState().createCampaign('Gray Dawn', 'mercenary');
});

it('shows nothing without prisoners', () => {
  const { container } = render(<Connected />);
  expect(container).toBeEmptyDOMElement();
});

it('asks before releasing, and pays an accepted ransom', () => {
  const captive = {
    faction: 'Kurita',
    capturedOn: '3025-01-01',
    matchId: 'match-1',
    contractId: 'contract-1',
    willingToDefect: false,
  };
  useCampaignStore()
    .getState()
    .updateCampaign({
      prisoners: [
        { ...captive, id: 'a', name: 'Kai Ward' },
        { ...captive, id: 'b', name: 'Victor Liao' },
      ],
      prisonerRansomOffer: {
        prisonerIds: ['b'],
        amount: 5000,
        offeredOn: '3025-01-01',
      },
    });
  const balance = () =>
    useCampaignStore().getState().campaign!.finances.balance.amount;
  const before = balance();
  render(<Connected />);
  expect(screen.queryByRole('button', { name: 'Recruit' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Accept Ransom' }));
  expect(balance() - before).toBe(5000);
  expect(screen.queryByText('Victor Liao')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Release' }));
  expect(screen.getByText('Kai Ward')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Release Prisoner' }));
  expect(screen.queryByTestId('prisoners-card')).toBeNull();
});
