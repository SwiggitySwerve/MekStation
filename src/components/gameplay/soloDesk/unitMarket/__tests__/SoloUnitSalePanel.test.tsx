import { fireEvent, render, screen } from '@testing-library/react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { PartQuality } from '@/types/campaign/quality/PartQuality';

import { SoloUnitSalePanel } from '../SoloUnitSalePanel';

const desk = {
  units: [
    { unit: { unitId: 'alpha', unitName: 'Atlas', chassisVariant: 'AS7-D' } },
    { unit: { unitId: 'bravo', unitName: 'Hunchback', chassisVariant: '4G' } },
  ],
  sales: [
    {
      unitId: 'alpha',
      quote: {
        price: 5000,
        newPrice: 10_000,
        quality: PartQuality.D,
        damaged: true,
        quirks: [],
        unpriced: [],
      },
    },
    { unitId: 'bravo', refusal: 'The employer paid for this wreck.' },
  ],
} as unknown as ISoloOperationDesk;

function show(change: Partial<ISoloOperationDesk> = {}, busy = false) {
  const onSell = jest.fn();
  const onChooseWreck = jest.fn();
  const { container } = render(
    <SoloUnitSalePanel
      desk={{ ...desk, ...change }}
      busy={busy}
      onSell={onSell}
      onChooseWreck={onChooseWreck}
    />,
  );
  const summary = container.querySelector('summary, button[aria-expanded]');
  if (summary) fireEvent.click(summary);
  return { container, onSell, onChooseWreck };
}

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

it('shows the price before it sells at that price', () => {
  const { onSell } = show();
  click('Get Price');
  expect(onSell).not.toHaveBeenCalled();
  screen.getByText(/Repair it first/);
  click('Keep');
  click('Get Price');
  click('Sell For 5,000 C-bills');
  expect(onSell.mock.calls).toEqual([['alpha', 5000]]);
});

it('sells also while the player is a guest in another campaign', () => {
  const store = useCampaignStore();
  store.getState().createCampaign('Shared', 'mercenary');
  store.setState(({ campaign }) => ({
    campaign: {
      ...campaign!,
      coopSession: createGuestCoopSession('match-1', 'ROOM42'),
    },
  }));
  show();
  expect(screen.getByRole('button', { name: 'Get Price' })).toBeEnabled();
});

it('says why a unit cannot be sold', () => {
  show();
  screen.getByText('The employer paid for this wreck.');
  expect(screen.getByRole('button', { name: 'Sell' })).toBeDisabled();
});

it('offers the choice between money and wreck, and is absent without sales', () => {
  const { onChooseWreck } = show({
    wrecks: [
      {
        matchId: 'match',
        contractId: 'contract',
        unitId: 'alpha',
        unitName: 'Atlas',
        amount: 900,
      },
    ],
  });
  click('Take the Money for Atlas');
  expect(onChooseWreck.mock.calls).toEqual([['alpha', 'money']]);
  expect(show({ sales: undefined }).container.childElementCount).toBe(0);
});
