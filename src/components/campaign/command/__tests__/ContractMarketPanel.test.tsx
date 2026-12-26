/**
 * Contract Market Panel — render tests
 *
 * Covers the scenarios "Contract Market lists
 * offers", "Declining a contract hides the offer", and "Contract Market
 * empty state".
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IContract } from '@/types/campaign/Mission';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { loadStarMap } from '@/lib/starmap/starMap';
import { SAMPLE_OFFERS } from '@/stores/campaign/__fixtures__/commandFixtures';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';

import { ContractMarketPanel } from '../ContractMarketPanel';

// The designs come from the catalog, which this page test does not read.
jest.mock('@/lib/campaign/readiness/airReadiness', () => ({
  ...jest.requireActual<typeof import('@/lib/campaign/readiness/airReadiness')>(
    '@/lib/campaign/readiness/airReadiness',
  ),
  readAirRefusals: () =>
    Promise.resolve(new Map([['tank', 'Cannot fight in toxic air.']])),
}));

// Not each test's wait for the map: reading it takes longer on a busy computer.
beforeAll(loadStarMap);

describe('ContractMarketPanel', () => {
  it('names the planet and whom its air keeps home before the offer is accepted', async () => {
    const unit = (unitId: string, unitName: string) =>
      ({ unitId, unitName }) as IRosterUnitProjection;
    const campaign = createCampaign('Gray Dawn', 'mercenary');
    const market = (systemId: string) => (
      <ContractMarketPanel
        offers={[{ ...SAMPLE_OFFERS[0]!, systemId }]}
        campaign={{ ...campaign, currentDate: new Date('3025-01-01') }}
        onAccept={() => {}}
        onDecline={() => {}}
      />
    );
    useCampaignRosterStore.setState({
      units: [unit('mech', 'Locust'), unit('tank', 'Manticore')],
    });
    const { rerender } = render(market('ankaa'));
    expect(await screen.findByTestId('offer-air-warning')).toHaveTextContent(
      '1 of your 2 units cannot fight on this planet: Manticore.',
    );
    expect(
      screen.getByTestId(`offer-planet-${SAMPLE_OFFERS[0]!.id}`),
    ).toHaveTextContent(
      'On Ankaa: 0.7 G, Thin Air, Poisonous Toxic Air, Extreme Heat',
    );

    act(() =>
      useCampaignRosterStore.setState({ units: [unit('tank', 'Manticore')] }),
    );
    expect(
      await screen.findByText('None of your units can fight on this planet.'),
    ).toBeInTheDocument();

    rerender(market('terra'));
    expect(screen.queryByTestId('offer-air-warning')).toBeNull();
    expect(
      screen.getByText('On Terra: Normal Gravity and Air'),
    ).toBeInTheDocument();
  });

  it('shows what the journey costs and warns before a signature that ends in debt', async () => {
    useCampaignRosterStore.setState({
      units: [{ unitId: 'mech', unitName: 'Locust' } as IRosterUnitProjection],
      pilots: [],
    });
    const steps = { pay: 7, support: 5, transport: 7, salvage: 9, command: 7 };
    const plain: IContract = { ...SAMPLE_OFFERS[0]!, systemId: 'Dieron' };
    const market = (offer: IContract, startingFunds: number) => {
      const campaign = createCampaign('Gray Dawn', 'mercenary', {
        startingFunds,
      });
      return (
        <ContractMarketPanel
          offers={[offer]}
          campaign={{
            ...campaign,
            currentDate: new Date('3025-01-02T00:00:00.000Z'),
            currentSystemId: 'terra',
          }}
          onAccept={() => {}}
          onDecline={() => {}}
        />
      );
    };
    const real: IContract = {
      ...plain,
      terms: {
        offered: steps,
        agreed: steps,
        fullPay: 1_000_000,
        journeyPay: 500_000,
      },
    };
    const { rerender } = render(market(real, 1_000_000));
    const journey = await screen.findByTestId(`offer-journey-${plain.id}`);
    // One jump and 18 days of a 'Mech bay (1,643) and a collar (14,286).
    expect(journey).toHaveTextContent('Journey There386,722');
    expect(journey).toHaveTextContent('Employer Pays at Signing250,000');
    expect(journey).toHaveTextContent('Lowest Cash on the Way863,278');
    expect(journey).not.toHaveTextContent('debt');

    rerender(market(real, 100_000));
    expect(
      screen.getByText(
        'Your cash does not cover the way there. You would arrive in debt.',
      ),
    ).toBeInTheDocument();

    rerender(market(plain, 1_000_000));
    expect(screen.queryByTestId(`offer-journey-${plain.id}`)).toBeNull();
  });

  it('says how far the offer is and when it would start', async () => {
    const campaign = createCampaign('Gray Dawn', 'mercenary');
    const offer = SAMPLE_OFFERS[0]!;
    const market = (systemId: string) => (
      <ContractMarketPanel
        offers={[{ ...offer, systemId }]}
        campaign={{
          ...campaign,
          currentDate: new Date('3025-01-01T00:00:00.000Z'),
          currentSystemId: 'terra',
        }}
        onAccept={() => {}}
        onDecline={() => {}}
      />
    );
    const { rerender } = render(market('Dieron'));
    expect(
      await screen.findByTestId(`offer-start-${offer.id}`),
    ).toHaveTextContent(/^18 days of travel, starts \d/);
    rerender(market('Terra'));
    expect(screen.getByTestId(`offer-start-${offer.id}`)).toHaveTextContent(
      'No travel, starts the day you sign',
    );
  });

  it('renders a card for every contract offer', () => {
    render(
      <ContractMarketPanel
        offers={SAMPLE_OFFERS}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    for (const offer of SAMPLE_OFFERS) {
      expect(screen.getByTestId(`offer-card-${offer.id}`)).toBeInTheDocument();
    }
  });

  it('shows employer, pay, salvage rights, and duration per offer', () => {
    render(
      <ContractMarketPanel
        offers={SAMPLE_OFFERS}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    const offer = SAMPLE_OFFERS[0];
    expect(
      screen.getByTestId(`offer-employer-${offer.id}`),
    ).toBeInTheDocument();
    expect(screen.getByTestId(`offer-pay-${offer.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`offer-salvage-${offer.id}`)).toBeInTheDocument();
    expect(
      screen.getByTestId(`offer-duration-${offer.id}`),
    ).toBeInTheDocument();
  });

  it('shows the salvage share the salvage engine will use', () => {
    const offer = { ...SAMPLE_OFFERS[0], salvagePercent: 35 };
    render(
      <ContractMarketPanel
        offers={[offer]}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    expect(screen.getByTestId(`offer-salvage-${offer.id}`)).toHaveTextContent(
      'Salvage: 35%',
    );
  });

  it('marks only the follow-up of a finished contract', () => {
    const [first, ...others] = SAMPLE_OFFERS;
    render(
      <ContractMarketPanel
        offers={[{ ...first!, followUpOf: 'c1' }, ...others]}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    expect(screen.getAllByText('Follow-Up')).toHaveLength(1);
    expect(screen.getByTestId(`offer-card-${first!.id}`)).toHaveTextContent(
      'Follow-Up',
    );
  });

  it('holds every offer while one is being signed or declined', () => {
    render(
      <ContractMarketPanel
        offers={SAMPLE_OFFERS}
        onAccept={() => {}}
        onDecline={() => {}}
        busyOfferId={SAMPLE_OFFERS[0].id}
      />,
    );
    for (const { id } of SAMPLE_OFFERS) {
      expect(screen.getByTestId(`offer-accept-${id}`)).toBeDisabled();
      expect(screen.getByTestId(`offer-decline-${id}`)).toBeDisabled();
    }
  });

  it('accept calls onAccept with the offer id', () => {
    const onAccept = jest.fn();
    render(
      <ContractMarketPanel
        offers={SAMPLE_OFFERS}
        onAccept={onAccept}
        onDecline={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId(`offer-accept-${SAMPLE_OFFERS[0].id}`));
    expect(onAccept).toHaveBeenCalledWith(SAMPLE_OFFERS[0].id);
  });

  it('decline calls onDecline with the offer id', () => {
    const onDecline = jest.fn();
    render(
      <ContractMarketPanel
        offers={SAMPLE_OFFERS}
        onAccept={() => {}}
        onDecline={onDecline}
      />,
    );
    fireEvent.click(screen.getByTestId(`offer-decline-${SAMPLE_OFFERS[0].id}`));
    expect(onDecline).toHaveBeenCalledWith(SAMPLE_OFFERS[0].id);
  });

  it('shows an empty state when the market has no offers', () => {
    render(
      <ContractMarketPanel
        offers={[]}
        onAccept={() => {}}
        onDecline={() => {}}
      />,
    );
    expect(screen.getByTestId('command-empty')).toBeInTheDocument();
  });
});
