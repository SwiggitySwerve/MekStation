/**
 * The Timeline page compares two events of the open campaign, and leads from
 * an event to the person, unit and battle it is about.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import AuditTimelinePage from '@/pages/audit/timeline';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

let id: string;

const press = (name: string | RegExp) =>
  userEvent.click(screen.getByRole('button', { name }));

function note(
  number: number,
  message: string,
  extra: Partial<IActivityLogEntry> = {},
): void {
  const day = `3025-01-0${number}`;
  campaignStore()
    .getState()
    .appendActivityLogEntry({
      id: `n${number}`,
      timestamp: `2026-01-0${number}T00:00:00.000Z`,
      campaignDay: number,
      campaignDate: day,
      category: 'personnel',
      message,
      payload: { event: 'day-event', dayEventType: 'x', severity: 'info' },
      ...extra,
    } as IActivityLogEntry);
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  const store = campaignStore().getState();
  id = store.createCampaign('Compare', 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  useCampaignRosterStore.getState().addUnit({
    unitId: 'u1',
    unitName: 'Atlas AS7-D',
    chassisVariant: 'Atlas AS7-D',
    readiness: 'Ready',
  });
  const transaction = (day: string, type: TransactionType, amount: number) => ({
    id: day,
    type,
    amount: new Money(amount),
    date: new Date(`${day}T00:00:00.000Z`),
    description: day,
  });
  store.updateCampaign({
    finances: {
      balance: new Money(1_000),
      transactions: [
        transaction('3025-01-02', TransactionType.Income, 5_000),
        transaction('3025-01-03', TransactionType.Income, 300),
        transaction('3025-01-04', TransactionType.Expense, 100),
        transaction('3025-01-06', TransactionType.Income, 9),
      ],
    },
  });
  note(2, 'First thing');
  note(3, 'Battle recorded: 1 pilot, 1 unit', {
    category: 'battle',
    about: { matchId: 'm 1', unitId: 'u1', pilotId: 'gone' },
  });
  note(4, 'Last thing');
});

it('compares two events, whichever is picked first', async () => {
  render(<AuditTimelinePage />);
  await press(/Last thing/);
  await press('Compare from Here');
  expect(
    screen.getByRole('button', { name: 'Cancel Comparison' }),
  ).toHaveFocus();
  await press(/First thing/);
  await press('Compare to Here');

  const card = within(screen.getByTestId('event-comparison'));
  expect(card.getByRole('heading')).toHaveFocus();
  const value = (title: string) => card.getByTitle(title).textContent;
  const icon = (title: string) =>
    card
      .getByTitle(title)
      .querySelector('[data-icon-name]')
      ?.getAttribute('data-icon-name');
  expect(value('Days Between')).toMatch(/Days Between\s+2$/);
  // Money of the first day is in the balance then; of a later day in neither.
  expect(value('Balance Then')).toMatch(/Balance Then\s+791\b/);
  expect(value('Balance Later')).toMatch(/Balance Later\s+991\b/);
  expect(value('Money In')).toMatch(/Money In\s+300\b/);
  expect(value('Money Out')).toMatch(/Money Out\s+100\b/);
  expect(value('Events Between')).toMatch(/Events Between\s+1$/);
  expect(value('Battle')).toMatch(/Battle\s+1$/);
  expect(icon('Money In')).toBe('money-in');
  expect(icon('Battle')).toBe('swords');

  await press('Close Comparison');
  expect(screen.queryByTestId('event-comparison')).not.toBeInTheDocument();
});

it('leads from an event to its unit and battle, not to somebody who is gone', async () => {
  render(<AuditTimelinePage />);
  await press(/1 pilot, 1 unit/);
  expect(
    screen.getByRole('link', { name: 'Open Atlas AS7-D' }),
  ).toHaveAttribute('href', `/gameplay/campaigns/${id}/repair-bay?unit=u1`);
  expect(screen.getByRole('link', { name: 'Watch Battle' })).toHaveAttribute(
    'href',
    '/gameplay/games/m%201/replay',
  );
  expect(screen.queryByRole('link', { name: /gone/ })).not.toBeInTheDocument();
});
