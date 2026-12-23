import { render, screen } from '@testing-library/react';

import { ActiveContractCard } from '../CampaignDashboardSummaryCards';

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
