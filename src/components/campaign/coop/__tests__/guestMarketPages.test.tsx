/** Market pages and the Medical Bay tell only those who can act what to do. */
import { act, render, screen } from '@testing-library/react';
import React from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { SAMPLE_MEDICAL_BAY } from '@/components/campaign/bays/__fixtures__/bayFixtures';
import { MedicalBay } from '@/components/campaign/bays/MedicalBay';
import { ContractMarketPanel } from '@/components/campaign/command/ContractMarketPanel';
import { HiringPanel } from '@/components/campaign/command/HiringPanel';
import { UnitMarketPanel } from '@/components/campaign/command/UnitMarketPanel';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

const nothing = () => undefined;
const HREF = '/gameplay/campaigns/shared';
const unit = {
  unitId: 'u-1',
  unitName: 'Atlas AS7-D',
} as unknown as IRosterUnitProjection;

const unitMarket = (marketOpen: boolean) => (
  <UnitMarketPanel
    offers={[]}
    marketOpen={marketOpen}
    balance={5000}
    units={[unit]}
    sale={null}
    busy={false}
    onBuy={nothing}
    onAskPrice={nothing}
    onSell={nothing}
    onKeep={nothing}
    campaignHref={HREF}
  />
);
const contracts = (marketOff: boolean) => {
  const { campaign } = useCampaignStore().getState();
  if (!campaign) throw new Error('no campaign');
  return (
    <ContractMarketPanel
      offers={[]}
      campaign={campaign}
      onAccept={nothing}
      onDecline={nothing}
      onNegotiate={nothing}
      marketOff={marketOff}
      campaignHref={HREF}
    />
  );
};

const PAGES: [string, () => React.ReactElement, RegExp][] = [
  ['an open unit market', () => unitMarket(true), /first day of each month/],
  ['a unit market that is off', () => unitMarket(false), /market is off/],
  ['an empty contract market', () => contracts(false), /come each month/],
  ['a contract market that is off', () => contracts(true), /while it is off/],
  [
    'a hiring market that is off',
    () => <HiringPanel candidates={[]} onHire={nothing} campaignHref={HREF} />,
    /Nobody applies/,
  ],
  [
    'the medical bay',
    () => <MedicalBay medicalBay={SAMPLE_MEDICAL_BAY} />,
    /heal with rest/,
  ],
];
const ORDERS = /Turn it on|Advance the/;

function open(guest: boolean, page: () => React.ReactElement): void {
  const store = useCampaignStore();
  store.getState().createCampaign('Shared', 'mercenary');
  if (guest)
    act(() => {
      store.getState().updateCampaign({
        coopSession: createGuestCoopSession('match-1', 'ROOM42'),
      });
    });
  render(page());
}

afterEach(resetCampaignStore);

it.each(PAGES)('gives a guest no orders on %s', (_name, page, fact) => {
  open(true, page);
  expect(screen.getByText(fact)).toBeInTheDocument();
  expect(screen.queryByText(ORDERS)).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

it('names once who chooses the doctors', () => {
  open(true, PAGES[5][1]);
  expect(screen.getAllByTestId('host-only')).toHaveLength(1);
});

it('keeps the sale and the way to the options for the host', () => {
  open(false, () => unitMarket(false));
  expect(screen.getByRole('button', { name: 'Get Price' })).toBeEnabled();
  expect(screen.getByRole('link', { name: 'Open Options' })).toHaveAttribute(
    'href',
    `${HREF}/options`,
  );
  expect(screen.getByText(ORDERS)).toBeInTheDocument();
});
