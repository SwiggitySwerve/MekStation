import { fireEvent, render, screen } from '@testing-library/react';

import { ActivityLogCard } from '../CampaignDashboardActivityCards';
import { FinancesCard } from '../CampaignDashboardSummaryCards';

const HIRED = 'Hired Ari Chen for 5,000 C-bills';

function showLog(): void {
  render(
    <ActivityLogCard
      campaignId="campaign-1"
      feed={{
        source: 'authoritative',
        status: 'ready',
        entries: [
          {
            ordinal: 0,
            occurredAt: '3025-01-01T00:00:00.000Z',
            campaignDay: 1,
            category: 'personnel',
            message: HIRED,
            actorPlayerId: 'gm-1',
          },
        ],
        viewerSeat: 'gm',
      }}
      rows={[
        { id: 'hire-1', campaignDay: 1, category: 'personnel', message: HIRED },
      ]}
    />,
  );
}

it('keeps the kinds of activity in one row that scrolls sideways', () => {
  showLog();
  const row = screen.getByRole('tablist');
  expect(row).toHaveClass('overflow-x-auto');
  expect(row).not.toHaveClass('flex-wrap');
  const tabs = screen.getAllByRole('tab');
  expect(tabs).toHaveLength(7);
  // A chosen tab keeps its height, so its word stays level with the others.
  for (const tab of tabs)
    expect(tab).toHaveClass('shrink-0', 'border-b-2', 'rounded-none');

  fireEvent.click(screen.getByRole('tab', { name: 'Personnel' }));
  expect(screen.getByTestId('activity-log-entry-hire-1')).toHaveTextContent(
    'Ari Chen for 5,000',
  );
});

it('draws the link to the whole log like the link to the ledger', () => {
  showLog();
  render(
    <FinancesCard
      campaignId="campaign-1"
      summary={{
        balanceFormatted: '0 C-bills',
        dailyCost: {
          perDay: [],
          total: 0,
          bills: [],
          unknownRunningCosts: 0,
          runwayDays: Infinity,
        },
      }}
    />,
  );
  const log = screen.getByRole('link', { name: 'View Full Log' });
  expect(log).toHaveAttribute('href', '/gameplay/campaigns/campaign-1/log');
  expect(log.className).toBe(
    screen.getByRole('link', { name: 'View Ledger' }).className,
  );
  expect(log.querySelector('svg')).not.toBeNull();
});
