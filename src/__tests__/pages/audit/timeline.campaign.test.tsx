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
} from '@testing-library/react';
import React from 'react';

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import AuditTimelinePage from '@/pages/audit/timeline';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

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

const deliveries = () =>
  screen.queryAllByText((text) => text.includes(DELIVERY));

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

  const filters = screen.getByTestId('timeline-filters');
  expect(filters).toHaveTextContent('Campaign');
  expect(filters).not.toHaveTextContent('Game');
  expect(screen.queryByText('Root events only')).not.toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText('Search events...'), {
    target: { value: 'medium laser' },
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  });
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
  fireEvent.click(screen.getByRole('button', { name: 'Last 30 Days' }));
  expect(screen.getByRole('button', { name: /Export \(60\)/ })).toBeEnabled();
  const recent = await exported();
  expect(recent).toHaveLength(60);
  expect(recent[0].id).toBe('note-119');

  fireEvent.click(screen.getByRole('button', { name: 'All Dates' }));
  fireEvent.change(screen.getByLabelText('To'), {
    target: { value: '3024-12-31' },
  });
  expect((await exported())[0].id).toBe('note-59');
});

it('dates a day by the campaign, not by the clock on the wall', async () => {
  openCompany();
  await advanceDay();
  render(<AuditTimelinePage />);
  expect(deliveries()[0]).toHaveTextContent('3025-01-25: ');
});

it('says when no campaign is open and links to the campaigns list', () => {
  render(<AuditTimelinePage />);
  expect(screen.getByText(/No campaign is open/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open Campaigns' })).toHaveAttribute(
    'href',
    '/gameplay/campaigns',
  );
});
