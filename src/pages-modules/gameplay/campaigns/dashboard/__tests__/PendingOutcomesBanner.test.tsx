/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import { render, screen } from '@testing-library/react';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { PendingOutcomesBanner } from '../PendingOutcomesBanner';

const outcomes = [{ matchId: 'battle' } as ICombatOutcome];

it('explains the pending result once and keeps the review route', () => {
  render(<PendingOutcomesBanner outcomes={outcomes} />);
  const notice = screen.getByTestId('pending-outcomes-banner');
  expect(notice).toHaveTextContent('1 Pending Battle Result');
  expect(notice.textContent?.match(/advance/gi)).toHaveLength(1);
  expect(notice).toHaveTextContent(/damage, salvage and pay/);
  expect(screen.getByRole('link', { name: 'Review Result' })).toHaveAttribute(
    'href',
    '/gameplay/games/battle/review',
  );
});

it('does not tell a read-only player to advance and preserves the error', () => {
  render(
    <PendingOutcomesBanner
      outcomes={outcomes}
      readOnly
      applyErrors={{ battle: 'Check the roster.' }}
    />,
  );
  expect(screen.getByRole('alert')).not.toHaveTextContent(/advance/i);
  expect(screen.getByRole('link', { name: /Review Result/ })).toHaveAttribute(
    'title',
    'Check the roster.',
  );
});

it('only calls a result recovered when it was counted again by this repair', () => {
  const { rerender } = render(
    <PendingOutcomesBanner outcomes={outcomes} recoveredIds={['battle']} />,
  );
  expect(screen.getByTestId('pending-outcomes-count')).toHaveTextContent(
    '1 Recovered Battle Result Pending',
  );
  rerender(
    <PendingOutcomesBanner outcomes={outcomes} recoveredIds={['different']} />,
  );
  expect(screen.getByTestId('pending-outcomes-count')).toHaveTextContent(
    '1 Pending Battle Result',
  );
});
