/**
 * Contract Market Panel — render tests
 *
 * Covers the scenarios "Contract Market lists
 * offers", "Declining a contract hides the offer", and "Contract Market
 * empty state".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { SAMPLE_OFFERS } from '@/stores/campaign/__fixtures__/commandFixtures';

import { ContractMarketPanel } from '../ContractMarketPanel';

describe('ContractMarketPanel', () => {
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
