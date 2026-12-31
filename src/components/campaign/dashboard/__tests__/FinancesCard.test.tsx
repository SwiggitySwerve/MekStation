import { render, screen } from '@testing-library/react';

import type { IDailyCostProjection } from '@/lib/campaign/dailyCostProjection';

import { FinancesCard } from '../CampaignDashboardSummaryCards';

function showFinances(
  dailyCost: Partial<IDailyCostProjection>,
  balanceFormatted = '995,000 C-bills',
): void {
  render(
    <FinancesCard
      campaignId="campaign-1"
      summary={{
        balanceFormatted,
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

it('names the balance as the current one and the sum as a cost', () => {
  showFinances({
    perDay: [{ id: 'salaries', label: 'Salaries', amount: 50 }],
    total: 50,
    runwayDays: 19900,
  });
  const balance = screen.getByTestId('finances-balance');
  // The label stays out of the figure, which browser tests read on its own.
  expect(balance).toHaveTextContent(/^995,000 C-bills$/);
  expect(balance.previousElementSibling).toHaveTextContent(/^Current Balance$/);
  const total = screen.getByTestId('finances-daily-total');
  expect(total.closest('dd')?.previousElementSibling).toHaveTextContent(
    /^Total Cost$/,
  );
});

it('writes costs and notes in the size of the other lines of the page', () => {
  showFinances({
    perDay: [{ id: 'salaries', label: 'Salaries', amount: 50 }],
    total: 50,
    runwayDays: 9,
    unknownRunningCosts: 1,
  });
  // The shared list is written smaller; its rows take the size from here.
  expect(screen.getByText('Salaries').closest('dl')).toHaveClass('*:text-sm');
  expect(screen.getByText(/^Excludes unknown/)).toHaveClass('text-sm');
});

it('shows the longest amounts whole', () => {
  showFinances(
    {
      perDay: [{ id: 'salaries', label: 'Salaries', amount: 9_876_543_210 }],
      total: 9_876_543_210,
      runwayDays: 1_234_567,
    },
    '-90,071,992,547,409 C-bills',
  );
  for (const [id, text] of [
    ['balance', '-90,071,992,547,409 C-bills'],
    ['daily-total', '9,876,543,210 C-bills/day'],
    ['runway-days', '1,234,567 days'],
  ]) {
    const figure = screen.getByTestId(`finances-${id}`);
    expect(figure).toHaveTextContent(text);
    const card = screen.getByTestId('dashboard-card-finances');
    for (let box = figure; box !== card; box = box.parentElement!)
      expect(box.className).not.toMatch(
        /truncate|line-clamp|overflow-|whitespace-nowrap/,
      );
  }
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
  expect(screen.queryByText('Total Cost')).toBeNull();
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
