import { render, screen } from '@testing-library/react';

import {
  ActiveContractCard,
  ForceCounts,
} from '../CampaignDashboardSummaryCards';

it.each([
  [1, '1 unit'],
  [4, '4 units'],
])('counts %s of any kind as units', (unitCount, text) => {
  render(
    <ForceCounts
      campaignId="campaign-1"
      snapshot={{
        unitCount,
        pilotCount: 4,
        injuredPilotCount: 1,
        repairQueueDepth: 0,
        unitsInRepair: 0,
      }}
    />,
  );
  expect(screen.getByRole('link', { name: text })).toHaveAttribute(
    'href',
    '/gameplay/campaigns/campaign-1/forces',
  );
});

it('shows how many of the contract battles were fought', () => {
  render(
    <ActiveContractCard
      campaignId="campaign-1"
      summary={{
        contract: {
          id: 'contract-1',
          name: 'Garrison Duty',
          employer: 'davion',
          daysRemaining: 12,
          battlesFought: 1,
          battlesTotal: 3,
        },
      }}
    />,
  );
  expect(
    screen.getByTestId('active-contract-objectives-progress'),
  ).toHaveTextContent('1 / 3 battles fought');
});

it.each([
  ['Garrison Duty for House Davion', 'Davion', false],
  ['Raid for Clan Wolf', 'Wolf', false],
  ['Raid for the Taurian Concordat', 'Taurian Concordat', false],
  // A name of its own does not say who pays.
  ['Hold the Line', 'Davion', true],
  ['Raid against House Davion', 'Davion', true],
  ['Raid for House Davion', 'Liao', true],
])('names the employer of "%s" (%s) once', (name, employer, ownFact) => {
  render(
    <ActiveContractCard
      campaignId="campaign-1"
      summary={{
        contract: {
          id: 'contract-1',
          name,
          employer,
          daysRemaining: 329,
          battlesFought: 1,
          battlesTotal: 1,
        },
      }}
    />,
  );
  expect(screen.getByText(name)).toBeVisible();
  expect(screen.queryAllByTitle('Employer')).toHaveLength(ownFact ? 1 : 0);
  if (ownFact) expect(screen.getByText(employer)).toBeVisible();
  // Every battle so far is fought, but the contract still runs.
  expect(
    screen.getByTestId('active-contract-days-remaining'),
  ).toHaveTextContent('329 days remaining');
});
