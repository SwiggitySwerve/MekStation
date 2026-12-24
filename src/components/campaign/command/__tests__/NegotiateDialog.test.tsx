/** Bargaining over an offer as a player does it, on the real campaign store. */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { contractFieldsFromTerms } from '@/lib/campaign/contracts/contractTerms';
import { SAMPLE_OFFERS } from '@/stores/campaign/__fixtures__/commandFixtures';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';

import { NegotiateDialog } from '../NegotiateDialog';

const offered = { pay: 7, support: 5, transport: 7, salvage: 5, command: 9 };
const offer = {
  ...SAMPLE_OFFERS[0],
  ...contractFieldsFromTerms({ offered, agreed: offered, fullPay: 1000 }),
};
const state = () => campaignStore().getState();
const saved = () =>
  (state().campaign as ICampaignWithCommand).contractMarket!.offers[0];
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
  resetCampaignStore();
  state().createCampaign('Gray Dawn', 'mercenary');
  state().switchCampaign({
    ...state().campaign!,
    contractMarket: { offers: [offer], declinedOfferIds: [] },
  } as ICampaignWithCommand);
});
afterEach(() => {
  jest.useRealTimers();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

function open(): jest.Mock {
  const onClose = jest.fn();
  render(
    <NegotiateDialog
      campaignId={state().campaign!.id}
      offer={offer}
      terms={offer.terms}
      onClose={onClose}
    />,
  );
  return onClose;
}

it('trades transport for pay and saves only on Agree to Terms', () => {
  const onClose = open();
  press('Raise Pay');
  expect(screen.getByRole('alert')).toHaveTextContent('Every raise costs');
  press('Lower Transport');
  press('Lower Transport');
  press('Raise Pay');
  expect(screen.getByTestId('term-transport')).toHaveTextContent('None');
  expect(screen.getByTestId('term-pay')).toHaveTextContent('110%');
  expect(saved().paymentTerms.basePayment.amount).toBe(1000);
  press('Agree to Terms');
  expect(onClose).toHaveBeenCalled();
  expect(saved().paymentTerms.basePayment.amount).toBe(1100);
});

it('takes a lowered term back the way it went down', () => {
  open();
  // Liaison goes down to House in two steps at once.
  press('Lower Command Rights');
  expect(screen.getByTestId('term-command')).toHaveTextContent('House');
  press('Raise Command Rights');
  expect(screen.getByTestId('term-command')).toHaveTextContent('Liaison');
  expect(screen.queryByText(/^Offered /)).not.toBeInTheDocument();
});

it('says why the company cannot haggle', () => {
  open();
  expect(
    screen.getByRole('button', { name: 'Haggle Over the Offer' }),
  ).toBeDisabled();
  expect(
    screen.getByText('Haggling takes an administrator on duty.'),
  ).toBeInTheDocument();
});

it('marks a non-negotiable term and lets neither button move it', () => {
  render(
    <NegotiateDialog
      campaignId={state().campaign!.id}
      offer={offer}
      terms={{ ...offer.terms, locked: ['pay'] } as typeof offer.terms}
      onClose={jest.fn()}
    />,
  );
  expect(screen.getAllByText('Non-Negotiable')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Raise Pay' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Lower Pay' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Lower Transport' })).toBeEnabled();
});
