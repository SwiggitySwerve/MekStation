/** The reputation card on the real campaign and roster stores. */
import { render, screen } from '@testing-library/react';
import React from 'react';

import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { MissionStatus } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { createContract, type IContract } from '@/types/campaign/Mission';

import { ReputationCard } from '../ReputationCard';

const state = () => campaignStore().getState();

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  state().createCampaign('Gray Dawn', 'mercenary');
});
afterEach(() => {
  jest.useRealTimers();
  resetCampaignStore();
});

/** One person hired in 3020 and these contracts since. */
function show(
  contracts: readonly Partial<IContract>[],
  reputationInBargaining = true,
): void {
  const campaign = state().campaign!;
  state().switchCampaign({
    ...campaign,
    options: { ...campaign.options, reputationInBargaining },
    missions: new Map(
      contracts.map((own, index) => [
        `c${index}`,
        {
          ...createContract({
            id: `c${index}`,
            name: 'Raid',
            employerId: 'davion',
            targetId: 'liao',
          }),
          ...own,
        },
      ]),
    ),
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
        new Date('3020-01-01'),
      ),
    ],
  });
  render(<ReputationCard />);
}
const won = { status: MissionStatus.SUCCESS, endDate: '3021-01-01' };
const card = () => screen.getByTestId('dashboard-card-reputation');

it('shows the score, what it is made of and what it pays for', () => {
  show([
    won,
    won,
    won,
    { status: MissionStatus.BREACH, endDate: '3022-01-01' },
  ]);
  expect(screen.getByTestId('reputation-score')).toHaveTextContent(/^1$/);
  expect(screen.getByTestId('reputation-successes')).toHaveTextContent('+3');
  expect(screen.getByTestId('reputation-breaches')).toHaveTextContent('-3');
  expect(screen.getByTestId('reputation-successes')).toHaveClass(
    'text-emerald-400',
  );
  expect(screen.getByTestId('reputation-breaches')).toHaveClass('text-red-400');
  expect(
    screen.getByTestId('reputation-score').previousElementSibling,
  ).toHaveTextContent(/^Current Score$/);
  // Its parts are written like the costs beside them.
  expect(screen.getByTestId('reputation-successes')).toHaveClass(
    'tabular-nums',
  );
  expect(screen.getByTestId('reputation-successes')).not.toHaveClass(
    'font-mono',
  );
  expect(card().querySelector('dl:last-of-type')).toHaveClass('*:text-sm');
  expect(card()).toHaveTextContent('Contracts Won (3)');
  expect(card()).toHaveTextContent('Starting Score+1');
  expect(card()).toHaveTextContent('Pays for 1 raise on every contract');
  // Nothing to say about what never happened.
  expect(screen.queryByTestId('reputation-loans')).not.toBeInTheDocument();
  expect(screen.queryByTestId('reputation-unreadable')).not.toBeInTheDocument();
});

it('leaves no empty list under a score that nothing made', () => {
  const campaign = state().campaign!;
  state().switchCampaign({
    ...campaign,
    options: { ...campaign.options, reputationInBargaining: true },
  });
  // Nobody is hired yet, so not even the point every company starts with.
  useCampaignRosterStore.setState({ campaignId: campaign.id, pilots: [] });
  render(<ReputationCard />);
  expect(screen.getByTestId('reputation-score')).toHaveTextContent(/^0$/);
  const note = screen.getByText(/^A score above 0 pays for raises/);
  expect(note.parentElement).toHaveClass('text-sm');
  for (const list of card().querySelectorAll('dl'))
    expect(list).not.toBeEmptyDOMElement();
});

it('says that an old contract without a date counts for nothing', () => {
  show([{ ...won, endDate: undefined }]);
  expect(screen.getByTestId('reputation-score')).toHaveTextContent(/^1$/);
  expect(screen.getByTestId('reputation-unreadable')).toHaveTextContent(
    '1 old contract without a clear result or date counts for nothing.',
  );
});

it('shows the score without the option, and promises no raise', () => {
  show([won], false);
  expect(screen.getByTestId('reputation-score')).toHaveTextContent(/^2$/);
  expect(card()).not.toHaveTextContent('raise');
});
