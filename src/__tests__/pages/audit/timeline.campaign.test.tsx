/**
 * The Timeline page shows what happened in the open campaign: the player's
 * real campaign store and day advance, then the rendered page, also after a
 * reload.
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

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { getEventStore } from '@/lib/events/EventStoreService';
import AuditTimelinePage from '@/pages/audit/timeline';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { EventCategory } from '@/types/events';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const TODAY = new Date('3025-01-25T00:00:00.000Z');
const DELIVERY = 'Delivery arrived: Medium Laser (1x)';

/** A company with one part arriving today. */
function openCompany(): void {
  const store = useCampaignStore();
  store.getState().createCampaign('Timeline Co.', 'mercenary', {
    startingFunds: 5_000_000,
    useAcquisitionSystem: true,
    personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
  });
  const campaign = store.getState().campaign!;
  const ready: ICampaignWithCommand = {
    ...campaign,
    currentDate: TODAY,
    shoppingList: {
      items: [
        {
          id: 'req-1',
          partId: 'medium-laser',
          partName: 'Medium Laser',
          quantity: 1,
          availability: AvailabilityRating.C,
          isConsumable: false,
          status: 'in_transit',
          orderedDate: '3025-01-20T00:00:00.000Z',
          deliveryDate: TODAY.toISOString(),
          attempts: 1,
        },
      ],
    },
  };
  store.setState({ campaign: ready });
}

async function advanceDay(): Promise<void> {
  await act(async () => {
    await useCampaignStore().getState().advanceDay();
  });
}

// The row's title is the whole message; an icon stands for some of its words.
const deliveries = () =>
  screen.queryAllByTitle((title) => title.includes(DELIVERY));

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
});
afterEach(cleanup);

it('shows a day event once, also after a reload and a repeated day', async () => {
  openCompany();
  const before = useCampaignStore().getState().campaign!;
  await advanceDay();
  // The same day run again (as after a lost save) logs nothing twice.
  act(() => useCampaignStore().setState({ campaign: before }));
  await advanceDay();

  render(<AuditTimelinePage />);
  expect(deliveries()).toHaveLength(1);
  expect(screen.queryByText(/market refreshed/i)).not.toBeInTheDocument();
  cleanup();

  resetCampaignStore();
  render(<AuditTimelinePage />);
  expect(deliveries()).toHaveLength(1);
});

it('searches and filters the entries, offering only filters that apply', async () => {
  openCompany();
  await advanceDay();
  render(<AuditTimelinePage />);

  const category = screen.getByLabelText('Category');
  expect(category).toHaveTextContent('Acquisitions');
  expect(category).not.toHaveTextContent('Battle');
  expect(screen.queryByText('Hide Follow-Up Events')).not.toBeInTheDocument();

  const search = screen.getByLabelText('Search events');
  fireEvent.change(search, { target: { value: 'no such thing' } });
  expect(deliveries()).toHaveLength(0);
  expect(screen.getByRole('status')).toHaveTextContent('0 events');
  fireEvent.change(search, { target: { value: 'medium laser' } });
  expect(deliveries()).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
  fireEvent.change(category, { target: { value: 'campaign.acquisitions' } });
  expect(deliveries()).toHaveLength(1);
});

it('filters by campaign dates and exports every match, not only the loaded rows', async () => {
  openCompany();
  const store = useCampaignStore();
  const { id } = store.getState().campaign!;
  act(() => {
    for (let n = 0; n < 120; n += 1)
      store.getState().appendActivityLogEntry({
        id: `note-${n}`,
        campaignId: id,
        campaignDate: n < 60 ? '3024-06-01' : '3025-01-10',
        category: 'battle',
        timestamp: new Date(2026, 0, 1, 0, 0, n).toISOString(),
        campaignDay: n,
        message: `Note ${n}`,
        payload: {
          event: 'day-event',
          dayEventType: 'note',
          severity: 'info',
        },
      });
  });
  // jsdom has no scrolling, so nothing more is loaded.
  window.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  const saved: Blob[] = [];
  URL.createObjectURL = (blob: Blob) => `blob:${saved.push(blob)}`;
  URL.revokeObjectURL = () => undefined;
  render(<AuditTimelinePage />);
  const exported = async (): Promise<readonly { id: string }[]> => {
    fireEvent.click(screen.getByRole('button', { name: /^Export/ }));
    fireEvent.click(screen.getByText('Export as JSON'));
    const reader = new FileReader();
    const text = new Promise<string>((resolve) => {
      reader.onload = () => resolve(String(reader.result));
    });
    reader.readAsText(saved.at(-1)!);
    return JSON.parse(await text) as { id: string }[];
  };
  expect(screen.getByText(/showing 50/)).toBeInTheDocument();
  expect(await exported()).toHaveLength(120);

  // The campaign is at 25 January 3025.
  const dates = screen.getByLabelText('Dates');
  fireEvent.change(dates, { target: { value: '30' } });
  expect(dates).toHaveDisplayValue('Last 30 Days');
  expect(screen.getByText(/^60 events/)).toBeInTheDocument();
  const recent = await exported();
  expect(recent).toHaveLength(60);
  expect(recent[0].id).toBe('note-119');

  fireEvent.change(dates, { target: { value: '' } });
  fireEvent.change(dates, { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText('To'), {
    target: { value: '3024-12-31' },
  });
  expect((await exported())[0].id).toBe('note-59');
});

it('dates a day by the campaign, as its log does', async () => {
  openCompany();
  await advanceDay();
  render(<AuditTimelinePage />);
  expect(deliveries()).toHaveLength(1);
  expect(
    screen.getByRole('heading', { name: `Day ${formatCampaignDate(TODAY)}` }),
  ).toBeInTheDocument();
  // The heading says the day, so the line does not say it again.
  expect(screen.queryByText(/3025-01-25/)).not.toBeInTheDocument();
});

it('shows one line for the repairs of a unit that wait', () => {
  openCompany();
  const store = useCampaignStore();
  const { id } = store.getState().campaign!;
  const message = 'Repair blocked for Atlas: missing parts';
  act(() => {
    for (const nth of [0, 1, 2])
      store.getState().appendActivityLogEntry({
        id: `act-day-${id}-standing-repair_blocked-Repair blocked for u-1: missing parts-${nth}`,
        category: 'technical',
        timestamp: '2026-12-24T12:00:00.000Z',
        campaignDay: 1,
        message,
        payload: {
          event: 'day-event',
          dayEventType: 'repair_blocked',
          severity: 'warning',
        },
      });
  });
  render(<AuditTimelinePage />);
  expect(screen.getAllByTitle(message)).toHaveLength(1);
  // The save keeps all it had.
  expect(store.getState().activityLog).toHaveLength(3);
});

it('says when no campaign is open and links to the campaigns list', () => {
  render(<AuditTimelinePage />);
  expect(screen.getByText('No Campaign Is Open')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open Campaigns' })).toHaveAttribute(
    'href',
    '/gameplay/campaigns',
  );
});

it('names an event in words and keeps its ids in the raw data', async () => {
  const store = getEventStore();
  store.clear();
  store.append({
    id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    sequence: 1,
    timestamp: '2026-12-23T12:00:00.000Z',
    category: EventCategory.Campaign,
    type: 'PendingOutcomeAdded',
    payload: { matchId: 'match-77', queueLength: 1 },
    context: { gameId: 'match-77' },
  });
  render(<AuditTimelinePage />);
  const line = screen.getByRole('button', { name: /Battle Result Waiting/ });
  expect(line).not.toHaveTextContent(/match-77|matchId|PendingOutcome/);

  fireEvent.click(line);
  const details = screen.getByTestId('event-details');
  expect(details).toHaveTextContent('Recorded Dec 23, 2026');
  expect(
    within(details).getByText(/"matchId": "match-77"/),
  ).toBeInTheDocument();
  store.clear();
});

it('keeps what led to an entry across a reload, and can hide what followed', () => {
  openCompany();
  const store = useCampaignStore();
  const { id } = store.getState().campaign!;
  const write = (entryId: string, message: string, causedBy?: string) =>
    store.getState().appendActivityLogEntry({
      id: entryId,
      campaignId: id,
      campaignDay: 1,
      category: 'battle',
      timestamp: '2026-01-01T00:00:00.000Z',
      message,
      ...(causedBy && { causedBy }),
      payload: { event: 'day-event', dayEventType: 'note', severity: 'info' },
    });
  act(() => {
    write('cause', 'The battle');
    write('effect', 'The prisoners', 'cause');
  });
  resetCampaignStore();
  render(<AuditTimelinePage />);

  fireEvent.click(screen.getByLabelText('Hide Follow-Up Events'));
  expect(screen.queryByText(/The prisoners/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /The battle/ }));
  expect(
    within(screen.getByRole('region', { name: 'What Followed' })).getByText(
      /The prisoners/,
    ),
  ).toBeInTheDocument();
});
