/** Bargaining over an offer as a player does it, on the real campaign store. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { contractFieldsFromTerms } from '@/lib/campaign/contracts/contractTerms';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import { SAMPLE_OFFERS } from '@/stores/campaign/__fixtures__/commandFixtures';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { NegotiateDialog } from '../NegotiateDialog';

const offered = { pay: 7, support: 5, transport: 7, salvage: 5, command: 9 };
const offer = {
  ...SAMPLE_OFFERS[0],
  ...contractFieldsFromTerms({ offered, agreed: offered, fullPay: 1000 }),
};
const state = () => campaignStore().getState();
const saved = () =>
  (state().campaign as ICampaignWithCommand).contractMarket!.offers[0];
const onChoose: React.ComponentProps<
  typeof NegotiateDialog
>['onChoose'] = async (choose) => (await choose()).applied;
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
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
      onChoose={onChoose}
      onClose={onClose}
    />,
  );
  return onClose;
}

it('trades transport for pay and saves only on Agree to Terms', async () => {
  const onClose = open();
  press('Raise Pay');
  expect(screen.getByRole('alert')).toHaveTextContent(
    /^Every raise .*costs 2 steps/,
  );
  press('Lower Transport');
  press('Lower Transport');
  press('Raise Pay');
  expect(screen.getByTestId('term-transport')).toHaveTextContent('None');
  expect(screen.getByTestId('term-pay')).toHaveTextContent('110%');
  expect(saved().paymentTerms.basePayment.amount).toBe(1000);
  press('Agree to Terms');
  await act(async () => {});
  expect(onClose).toHaveBeenCalled();
  expect(saved().paymentTerms.basePayment.amount).toBe(1100);
});

/** One person since the start: a reputation of 1. */
function hire(reputationInBargaining: boolean): void {
  const campaign = state().campaign!;
  state().updateCampaign({
    options: { ...campaign.options, reputationInBargaining },
  });
  useCampaignRosterStore.setState({
    campaignId: campaign.id,
    pilots: [
      recruitRosterEntry(
        {
          id: 'pilot-1',
          name: 'Ada Quill',
          role: CampaignPersonnelRole.PILOT,
          skills: {},
          experienceLevel: MarketExperienceLevel.REGULAR,
        },
        campaign.currentDate,
      ),
    ],
  });
}

it('says which raise the reputation paid for', async () => {
  hire(true);
  open();
  const budget = () => screen.getByTestId('reputation-raises');
  expect(budget()).toHaveTextContent(
    'Your reputation of 1 pays for one more raise. 1 free raise left.',
  );
  press('Raise Pay');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(budget()).toHaveTextContent('0 free raises left.');
  expect(screen.getByTestId('term-pay').closest('li')).toHaveTextContent(
    'One Raise Free From Reputation',
  );
  press('Agree to Terms');
  await act(async () => {});
  expect(saved().paymentTerms.basePayment.amount).toBe(1100);
});

it('does not speak of reputation while the option is off', () => {
  hire(false);
  open();
  expect(screen.queryByText(/reputation/i)).not.toBeInTheDocument();
  press('Raise Pay');
  expect(screen.getByRole('alert')).toHaveTextContent('Every raise costs');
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

it('brings the answer to the haggling into view', () => {
  const scrolled = jest.fn();
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled(this.textContent);
  };
  const dialog = (terms: typeof offer.terms) => (
    <NegotiateDialog
      campaignId={state().campaign!.id}
      offer={offer}
      terms={terms}
      onChoose={onChoose}
      onClose={jest.fn()}
    />
  );
  const haggled = {
    ...offer.terms,
    haggle: {
      kind: 'haggle',
      negotiator: 'Ada Quill',
      margin: -1,
      moved: ['pay'],
    },
  } as unknown as typeof offer.terms;
  const { rerender, unmount } = render(dialog(offer.terms));
  expect(scrolled).not.toHaveBeenCalled();
  rerender(dialog(haggled));
  const answer = 'Ada Quill haggled and the employer cut its offer: Pay.';
  expect(screen.getByRole('status')).toHaveTextContent(answer);
  expect(scrolled).toHaveBeenCalledWith(answer);
  // Opened again later, the dialog starts at its first term.
  scrolled.mockClear();
  unmount();
  render(dialog(haggled));
  expect(scrolled).not.toHaveBeenCalled();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

it('marks a non-negotiable term and lets neither button move it', () => {
  render(
    <NegotiateDialog
      campaignId={state().campaign!.id}
      offer={offer}
      terms={{ ...offer.terms, locked: ['pay'] } as typeof offer.terms}
      onChoose={onChoose}
      onClose={jest.fn()}
    />,
  );
  expect(screen.getAllByText('Non-Negotiable')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Raise Pay' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Lower Pay' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Lower Transport' })).toBeEnabled();
});
