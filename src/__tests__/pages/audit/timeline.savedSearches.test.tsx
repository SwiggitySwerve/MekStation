/**
 * Saved searches on the Timeline page: the current filters kept under a name in
 * this browser, picked again and deleted.
 */
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import AuditTimelinePage from '@/pages/audit/timeline';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const KEY = 'mekstation:timeline-searches';

/** A company on `today` with one log note on each given day. */
function openCompany(today: string, noteDays: readonly string[] = []): void {
  const store = useCampaignStore();
  store.getState().createCampaign('Search Co.', 'mercenary', {});
  const campaign = store.getState().campaign!;
  store.setState({
    campaign: { ...campaign, currentDate: new Date(`${today}T00:00:00.000Z`) },
  });
  noteDays.forEach((campaignDate, n) =>
    store.getState().appendActivityLogEntry({
      id: `note-${n}`,
      campaignId: campaign.id,
      campaignDate,
      category: 'battle',
      timestamp: new Date(2026, 0, 1, 0, 0, n).toISOString(),
      campaignDay: n,
      message: `Note ${n}`,
      payload: { event: 'day-event', dayEventType: 'note', severity: 'info' },
    }),
  );
}

/** Moves the open campaign to another day. */
function moveTo(today: string): void {
  const store = useCampaignStore();
  const campaign = store.getState().campaign!;
  act(() =>
    store.setState({
      campaign: { ...campaign, currentDate: new Date(`${today}T00:00:00Z`) },
    }),
  );
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noSavedSearchControl = () =>
  expect(
    screen.queryByRole('button', { name: /Saved? Search/ }),
  ).not.toBeInTheDocument();
const search = () => screen.getByLabelText('Search events');
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Keeps the filters now set under `name`. */
function saveAs(name: string): void {
  fireEvent.click(button(/^(Save Search|Saved Searches)$/));
  type('Name', name);
  fireEvent.click(button('Save'));
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
});
afterEach(cleanup);

it('shows nothing until a filter is set or a search is saved', () => {
  openCompany('3025-01-25', ['3025-01-24']);
  render(<AuditTimelinePage />);
  noSavedSearchControl();

  type('Search events', 'note');
  expect(button('Save Search')).toBeInTheDocument();
});

it('keeps a search under a name, and picks it again after a reload', () => {
  openCompany('3025-01-25', ['3025-01-24']);
  render(<AuditTimelinePage />);
  type('Search events', 'note 0');
  type('Category', 'campaign.battle');
  saveAs('First Note');
  cleanup();

  render(<AuditTimelinePage />);
  fireEvent.click(button('Saved Searches'));
  fireEvent.click(button('First Note'));

  expect(search()).toHaveValue('note 0');
  expect(screen.getByLabelText('Category')).toHaveValue('campaign.battle');
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
});

it('keeps recent days relative to the day of the campaign', () => {
  openCompany('3025-01-25', ['3025-01-20', '3025-03-25']);
  render(<AuditTimelinePage />);
  type('Dates', '30');
  saveAs('This Month');
  fireEvent.click(button('Clear Filters'));

  moveTo('3025-04-01');
  // A custom range left open must give way to the saved choice.
  type('Dates', 'custom');
  fireEvent.click(button('Saved Searches'));
  fireEvent.click(button('This Month'));

  expect(screen.getByLabelText('Dates')).toHaveDisplayValue('Last 30 Days');
  expect(screen.getByRole('status')).toHaveTextContent('1 event');
  expect(screen.getByText(/Note 1/)).toBeInTheDocument();
});

it('keeps a custom range as the days it names', () => {
  openCompany('3025-01-25', ['3025-01-20']);
  render(<AuditTimelinePage />);
  type('Dates', 'custom');
  type('From', '3025-01-19');
  saveAs('Since the Raid');
  fireEvent.click(button('Clear Filters'));

  moveTo('3025-04-01');
  fireEvent.click(button('Saved Searches'));
  fireEvent.click(button('Since the Raid'));

  expect(screen.getByLabelText('From')).toHaveValue('3025-01-19');
});

it('replaces a search of the same name and deletes one after a question', () => {
  openCompany('3025-01-25', ['3025-01-24']);
  render(<AuditTimelinePage />);
  type('Search events', 'note');
  saveAs('Mine');
  type('Search events', 'note 0');
  fireEvent.click(button('Saved Searches'));
  type('Name', 'Mine');
  fireEvent.click(button('Replace'));
  fireEvent.click(button('Clear Filters'));

  fireEvent.click(button('Saved Searches'));
  const list = screen.getByRole('list', { name: 'Saved searches' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  fireEvent.click(button('Delete Mine'));
  fireEvent.click(button('Delete Search'));

  noSavedSearchControl();
  expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual([]);
});

it('asks for a name before saving', () => {
  openCompany('3025-01-25', ['3025-01-24']);
  render(<AuditTimelinePage />);
  type('Search events', 'note');
  saveAs('   ');

  expect(screen.getByRole('alert')).toHaveTextContent('Enter a name.');
});

it.each([
  ['text that is not JSON', 'not json'],
  ['another shape', '{"name":"old"}'],
  [
    'entries without a usable filter',
    JSON.stringify([
      null,
      'text',
      { name: 'No Filter' },
      { name: 'Bad Days', lastDays: 12 },
      { name: 'Bad Date', from: 'yesterday' },
      { name: 'Bad Types', types: 'campaign.battle' },
      { searchQuery: 'nameless' },
    ]),
  ],
])('ignores stored data that is %s', (_, stored) => {
  window.localStorage.setItem(KEY, stored);
  openCompany('3025-01-25', ['3025-01-24']);
  render(<AuditTimelinePage />);

  noSavedSearchControl();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
