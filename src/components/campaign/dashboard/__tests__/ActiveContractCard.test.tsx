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
