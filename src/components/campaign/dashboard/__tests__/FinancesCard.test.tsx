import { render, screen } from '@testing-library/react';

import type { IDailyCostProjection } from '@/lib/campaign/dailyCostProjection';

import { FinancesCard } from '../CampaignDashboardSummaryCards';

function showFinances(dailyCost: Partial<IDailyCostProjection>): void {
  render(
    <FinancesCard
      campaignId="campaign-1"
      summary={{
        balanceFormatted: '995,000 C-bills',
        dailyCost: {
          perDay: [],
          total: 0,
          bills: [],
          unknownRunningCosts: 0,
          runwayDays: Infinity,
          ...dailyCost,
        },
      }}
    />,
  );
}

it('names the unit and period of every cost and how long the money lasts', () => {
  showFinances({
    perDay: [
      { id: 'salaries', label: 'Salaries', amount: 1500 },
      { id: 'maintenance', label: 'Maintenance', amount: 50 },
    ],
    total: 1550,
    runwayDays: 19900,
  });
  expect(screen.getByTestId('finances-daily-salaries')).toHaveTextContent(
    /^1,500 C-bills\/day$/,
  );
  expect(screen.getByTestId('finances-daily-total')).toHaveTextContent(
    /^1,550 C-bills\/day$/,
  );
  expect(screen.getByText('Money Lasts')).toBeVisible();
  expect(screen.getByTestId('finances-runway-days')).toHaveTextContent(
    /^19,900 days$/,
  );
});

it('writes the figures in the page font with aligned digits', () => {
  showFinances({
    perDay: [{ id: 'salaries', label: 'Salaries', amount: 50 }],
    total: 50,
    runwayDays: 1,
  });
  for (const id of ['daily-salaries', 'daily-total', 'runway-days']) {
    const figure = screen.getByTestId(`finances-${id}`);
    expect(figure).toHaveClass('tabular-nums');
    expect(figure).not.toHaveClass('font-mono');
  }
  expect(screen.getByTestId('finances-runway-days')).toHaveTextContent(
    /^1 day$/,
  );
});

it('says once, in words, that nothing costs money', () => {
  showFinances({});
  expect(screen.getByTestId('finances-runway-days')).toHaveTextContent(
    'No daily costs.',
  );
  expect(screen.queryByText(/∞/)).toBeNull();
  expect(screen.queryByText('Total')).toBeNull();
});

it.each([Infinity, 120])(
  'qualifies a projection of %s days when a unit has no cost estimate',
  (runwayDays) => {
    showFinances({ runwayDays, unknownRunningCosts: 1 });
    expect(screen.queryByText('No daily costs.')).toBeNull();
    expect(
      screen.getByText('Excludes unknown running costs for 1 unit.'),
    ).toBeVisible();
    if (Number.isFinite(runwayDays))
      expect(screen.getByTestId('finances-runway-days')).toHaveTextContent(
        '120 days',
      );
  },
);
