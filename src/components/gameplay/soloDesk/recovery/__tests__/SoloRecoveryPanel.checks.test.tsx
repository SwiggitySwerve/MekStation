/**
 * An order whose days roll dice names the checks before it is accepted, and
 * what happened is shown from the order's receipt afterwards.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  expect(checks).toHaveTextContent('Turnover checks on 3025-02-01.');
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
  expect(results).toHaveTextContent('Rest for 14 days · 14 days');
  expect(results).toHaveTextContent('3025-02-01: Ana has deserted.');
});
