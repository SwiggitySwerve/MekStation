/**
 * An order whose days roll dice names the checks before it is accepted, and
 * what happened is shown from the order's receipt afterwards.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';

import '@testing-library/jest-dom';
import { SoloRecoveryPanel } from '../SoloRecoveryPanel';
import { SERVICE_ID, recoveryDesk, serviceQuote } from './soloRecoveryFixture';

const onRecover = () => Promise.resolve(true);

it('names the checks and says their results come after accepting', async () => {
  render(
    <SoloRecoveryPanel
      desk={{
        ...recoveryDesk,
        recovery: [
          {
            ...serviceQuote,
            checks: {
              lines: ['Turnover checks on 3025-02-01.'],
              balanceMayChange: true,
            },
          },
        ],
      }}
      busy={false}
      onRecover={onRecover}
    />,
  );
  await userEvent.selectOptions(
    screen.getByTestId('recovery-choice') as HTMLSelectElement,
    SERVICE_ID,
  );
  const checks = screen.getByTestId('recovery-checks');
  expect(
    within(checks).getByRole('heading', { name: 'Checks During These Days' }),
  ).toBeInTheDocument();
  expect(checks).toHaveTextContent(
    `Turnover checks on ${formatCampaignDate('3025-02-01')}.`,
  );
  expect(checks).toHaveTextContent('Results are known only after you accept.');
  expect(checks).toHaveTextContent('the balance can differ');
});

it('shows what happened in the last order, even with no order left', () => {
  const receipt = {
    id: 'solo-recovery-abc',
    type: 'expense',
    amount: 0,
    date: '3025-02-08T00:00:00.000Z',
    description: 'Rest for 14 days · 14 days',
  };
  render(
    <SoloRecoveryPanel
      desk={{
        ...recoveryDesk,
        recovery: [],
        transactions: [
          { ...receipt, notes: ['3025-02-01: Ana has deserted.'] },
        ],
      }}
      busy={false}
      onRecover={onRecover}
    />,
  );
  const results = screen.getByTestId('recovery-results');
  expect(within(results).getByText('Rest')).toBeInTheDocument();
  expect(within(results).getByText('14 days')).toBeInTheDocument();
  expect(within(results).getByRole('listitem')).toHaveTextContent(
    `${formatCampaignDate('3025-02-01')} Ana has deserted.`,
  );
});

it('keeps the results of earlier orders, newest first', async () => {
  const receipt = (day: number) => ({
    id: `solo-recovery-${day}`,
    type: 'expense',
    amount: 0,
    date: `3025-02-0${day}T00:00:00.000Z`,
    description: `Order ${day}`,
    notes: [`Result ${day}.`],
  });
  render(
    <SoloRecoveryPanel
      desk={{
        ...recoveryDesk,
        recovery: [],
        transactions: [1, 2, 3, 4, 5, 6, 7].map(receipt),
      }}
      busy={false}
      onRecover={onRecover}
    />,
  );
  const results = screen.getByTestId('recovery-results');
  expect(results).toHaveTextContent('Result 7.');
  // Nothing of a closed list is drawn.
  expect(results).not.toHaveTextContent('Result 6.');
  await userEvent.click(screen.getByText('Earlier Order Results (6)'));
  const shown = [...results.textContent!.matchAll(/Result (\d)\./g)].map(
    (match) => match[1],
  );
  expect(shown).toEqual(['7', '6', '5', '4', '3', '2', '1']);
});

it('shows earlier results when the latest order had none', async () => {
  const older = {
    id: 'solo-recovery-old',
    type: 'expense',
    amount: 0,
    date: '3025-02-01T00:00:00.000Z',
    description: 'Older order',
    notes: ['Something happened.'],
  };
  render(
    <SoloRecoveryPanel
      desk={{
        ...recoveryDesk,
        recovery: [],
        transactions: [
          older,
          { ...older, id: 'solo-recovery-new', notes: undefined },
        ],
      }}
      busy={false}
      onRecover={onRecover}
    />,
  );
  expect(screen.queryByText('Last Order Results')).not.toBeInTheDocument();
  await userEvent.click(screen.getByText('Earlier Order Results (1)'));
  expect(screen.getByTestId('recovery-results')).toHaveTextContent(
    'Something happened.',
  );
});
