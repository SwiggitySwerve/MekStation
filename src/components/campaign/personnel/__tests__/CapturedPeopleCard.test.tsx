/** The captured people card against the real campaign and roster stores. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useStore } from 'zustand';

import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { CapturedPeopleCard } from '../CapturedPeopleCard';

function Connected(): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  return campaign ? <CapturedPeopleCard campaign={campaign} /> : null;
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignStore().getState().createCampaign('Gray Dawn', 'mercenary');
});

it('shows nothing while nobody is captured', () => {
  const { container } = render(<Connected />);
  expect(container).toBeEmptyDOMElement();
});

it('pays the ransom, and says so when the money is missing', () => {
  const captive = {
    faction: 'Kurita',
    capturedOn: '3025-01-01',
    // No such contract any more: they can be bought back at plain value.
    contractId: 'gone',
  };
  const contract = createContract({
    id: 'raid',
    name: 'Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.ACTIVE,
  });
  const { updateCampaign, campaign } = useCampaignStore().getState();
  const balance = () =>
    useCampaignStore().getState().campaign!.finances.balance.amount;
  const start = 5000;
  updateCampaign({
    finances: { ...campaign!.finances, balance: new Money(start) },
    missions: new Map([[contract.id, contract]]),
    capturedPeople: [
      { ...captive, pilotId: 'a' },
      { ...captive, pilotId: 'b', contractId: contract.id },
    ],
    capturedRansomOffer: {
      pilotIds: ['b'],
      amount: start + 1,
      offeredOn: '3025-01-01',
    },
  });
  render(<Connected />);
  const pay = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Pay Ransom' }));
  pay();
  expect(screen.getByRole('alert')).toHaveTextContent(/not have the money/);
  expect(balance()).toBe(start);

  React.act(() =>
    updateCampaign({
      capturedRansomOffer: {
        pilotIds: ['b'],
        amount: 1000,
        offeredOn: '3025-01-01',
      },
    }),
  );
  pay();
  expect(balance()).toBe(start - 1000);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getAllByRole('button', { name: /Buy Back/ })).toHaveLength(1);

  const store = useCampaignStore();
  React.act(() =>
    store.setState(({ campaign: paid }) => ({
      campaign: paid && { ...paid, coopSession: { mode: 'guest' } },
    })),
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByTestId('host-only')).toHaveTextContent('pay a ransom');
});
