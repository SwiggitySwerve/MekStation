/**
 * Hiring Panel — render tests
 *
 * Covers the scenarios "Hiring page lists market
 * candidates" and "Hiring page empty state".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { SAMPLE_CANDIDATES } from '@/stores/campaign/__fixtures__/commandFixtures';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import { HiringPanel } from '../HiringPanel';

describe('HiringPanel', () => {
  it('renders a card for every market candidate', () => {
    render(<HiringPanel candidates={SAMPLE_CANDIDATES} onHire={() => {}} />);
    for (const offer of SAMPLE_CANDIDATES) {
      expect(
        screen.getByTestId(`candidate-card-${offer.id}`),
      ).toBeInTheDocument();
    }
  });

  it('shows skills, salary, and the experience trait for each candidate', () => {
    render(<HiringPanel candidates={SAMPLE_CANDIDATES} onHire={() => {}} />);
    const offer = SAMPLE_CANDIDATES[0];
    expect(
      screen.getByTestId(`candidate-skills-${offer.id}`),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId(`candidate-salary-${offer.id}`),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId(`candidate-traits-${offer.id}`),
    ).toBeInTheDocument();
  });

  it.each([
    [CampaignPersonnelRole.ADMIN_HR, 'Administration 5+'],
    [CampaignPersonnelRole.DOCTOR, 'Medicine 8+'],
    [CampaignPersonnelRole.MEK_TECH, 'Technician 6+'],
  ])('names what a regular %s can do', (role, skill) => {
    const offer = { ...SAMPLE_CANDIDATES[1], role };
    render(<HiringPanel candidates={[offer]} onHire={() => {}} />);
    expect(
      screen.getByTestId(`candidate-skills-${offer.id}`),
    ).toHaveTextContent(new RegExp(`^${skill.replace('+', '\\+')}$`));
  });

  it.each([
    { pay: false, free: true },
    { pay: true, free: false },
    { pay: undefined, free: false },
  ])('shows the price by payForRecruitment $pay', ({ pay, free }) => {
    const store = useCampaignStore();
    store.getState().createCampaign('Test', 'mercenary');
    const campaign = store.getState().getCampaign()!;
    store.getState().updateCampaign({
      options: { ...campaign.options, payForRecruitment: pay },
    });
    const offer = SAMPLE_CANDIDATES[0];
    render(<HiringPanel candidates={[offer]} onHire={() => {}} />);
    expect(
      screen.getByTestId(`candidate-salary-${offer.id}`),
    ).toHaveTextContent(free ? 'Free' : new Money(offer.hireCost).format());
    resetCampaignStore();
  });

  it('hire calls onHire with the offer id', () => {
    const onHire = jest.fn();
    render(<HiringPanel candidates={SAMPLE_CANDIDATES} onHire={onHire} />);
    fireEvent.click(
      screen.getByTestId(`candidate-hire-${SAMPLE_CANDIDATES[0].id}`),
    );
    expect(onHire).toHaveBeenCalledWith(SAMPLE_CANDIDATES[0].id);
  });

  it('shows an empty state when the market has no candidates', () => {
    render(<HiringPanel candidates={[]} onHire={() => {}} />);
    expect(screen.getByTestId('command-empty')).toBeInTheDocument();
  });

  it.each([
    [PersonnelMarketStyle.DISABLED, 'Hiring Is Off', '/c1/options'],
    [undefined, 'Hiring Is Off', '/c1/options'],
    [PersonnelMarketStyle.MEKHQ, 'No Candidates on the Market', '/c1'],
  ])('says why nobody is offered with the market %s', (style, title, href) => {
    const store = useCampaignStore();
    store.getState().createCampaign('Test', 'mercenary');
    const campaign = store.getState().getCampaign()!;
    store.getState().updateCampaign({
      options: { ...campaign.options, personnelMarketStyle: style },
    });
    render(
      <HiringPanel candidates={[]} onHire={() => {}} campaignHref="/c1" />,
    );
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', href);
    resetCampaignStore();
  });

  it('disables the hire button for a candidate being hired', () => {
    render(
      <HiringPanel
        candidates={SAMPLE_CANDIDATES}
        onHire={() => {}}
        hiringOfferId={SAMPLE_CANDIDATES[0].id}
      />,
    );
    expect(
      screen.getByTestId(`candidate-hire-${SAMPLE_CANDIDATES[0].id}`),
    ).toBeDisabled();
  });
});
