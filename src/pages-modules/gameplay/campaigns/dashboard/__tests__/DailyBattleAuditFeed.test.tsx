import { render, screen } from '@testing-library/react';

import type { IDailyBattleAuditEntry } from '@/types/campaign/IDailyBattleAuditEntry';

import { DailyBattleAuditFeed } from '../DailyBattleAuditFeed';

/** A day with nothing on it but what a test sets. */
function auditDay(
  set: Partial<IDailyBattleAuditEntry>,
): IDailyBattleAuditEntry {
  return {
    date: '3025-02-03',
    matches: [],
    matchesProcessed: 0,
    totalXpAwarded: 0,
    pilotsWounded: 0,
    pilotsKia: 0,
    pilotsMia: 0,
    salvageValueSecured: 0,
    repairTicketsCreated: 0,
    contractsClosed: [],
    ...set,
  };
}

it('shows an aborted battle with its icon and keeps the word', () => {
  render(
    <DailyBattleAuditFeed
      entries={[
        auditDay({
          matches: [
            {
              matchId: 'match-1',
              contractId: null,
              summary: 'Draw — aborted (2 pilots)',
            },
          ],
          matchesProcessed: 1,
        }),
      ]}
    />,
  );
  const link = screen.getByTestId('audit-match-link-match-1');
  expect(
    screen.getByTitle('aborted').querySelector('[data-icon-name]'),
  ).toHaveAttribute('data-icon-name', 'aborted');
  expect(link).toHaveTextContent('aborted 2 pilots');
});

it.each([
  [
    'Victory — ended (2 pilots)',
    'trophy game-over pilot',
    'Victory ended 2 pilots',
  ],
  // A summary that is not a result keeps its words.
  ['Raid on Destroyed Bridge', 'swords', 'Raid on Destroyed Bridge'],
])('shows "%s" with its icons', (summary, icons, words) => {
  render(
    <DailyBattleAuditFeed
      entries={[
        auditDay({
          matches: [{ matchId: 'match-1', contractId: null, summary }],
          matchesProcessed: 1,
        }),
      ]}
    />,
  );
  const row = screen.getByTitle(summary);
  expect(
    Array.from(row.querySelectorAll('[data-icon-name]'), (icon) =>
      icon.getAttribute('data-icon-name'),
    ).join(' '),
  ).toBe(icons);
  for (const word of words.split(' ')) expect(row).toHaveTextContent(word);
});

it('names a closed contract', () => {
  render(
    <DailyBattleAuditFeed
      entries={[auditDay({ contractsClosed: ['contract-7f3a'] })]}
      contracts={new Map([['contract-7f3a', { name: 'Hold the Line' }]])}
    />,
  );
  screen.getByText('Hold the Line');
});

it('shows the salvage of a day in whole C-bills', () => {
  render(
    <DailyBattleAuditFeed
      entries={[
        auditDay({ matchesProcessed: 1, salvageValueSecured: 1234567.5 }),
      ]}
    />,
  );
  expect(screen.getByTestId('audit-entry-3025-02-03')).toHaveTextContent(
    '1,234,568 C-bills',
  );
});

it('stands in the same box as every other card, under a plain title', () => {
  render(<DailyBattleAuditFeed entries={[auditDay({})]} />);
  const card = screen.getByRole('region', { name: 'Recent Battles' });
  expect(card).toBe(screen.getByTestId('daily-battle-audit-feed'));
  expect(card).toHaveClass('bg-surface-base/50', 'mb-6');
  expect(card).not.toHaveClass('bg-surface-raised');
});
