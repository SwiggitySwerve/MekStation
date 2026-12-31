/** Restoring one campaign must not rewind this browser's separate activity log. */
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import { ACTIVITY_LOG_MAX_ENTRIES } from '@/types/campaign/ActivityLog';

import {
  fakeServer,
  newCampaign,
  openWindow,
  rows,
  server,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

type Page = ReturnType<typeof openWindow>;

const entry = (id: string): IActivityLogEntry => ({
  id,
  category: 'finances',
  timestamp: '2026-12-30T01:00:00.000Z',
  campaignDay: 1,
  message: 'Contract paid',
  payload: { event: 'contract-payout', amount: 500, currency: 'C-bills' },
});

const log = (page: Page) =>
  page.campaign
    .getState()
    .activityLog.map(({ campaignId, id }) => [campaignId, id]);

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  server.down = false;
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function switchCampaign(offline: boolean) {
  const b = await newCampaign('B');
  const a = await newCampaign('A');
  const page = openWindow();
  await page.open(a);
  page.campaign.getState().appendActivityLogEntry(entry('first'));
  page.rename('A changed');
  server.down = offline;
  expect((await page.save()).status).toBe(offline ? 'error' : 'saved');
  server.down = false;
  await page.open(b);
  expect(page.campaign.getState().campaign?.id).toBe(b);
  return { a, b, page };
}

it.each<[string, boolean]>([
  ['saved', false],
  ['recovered from a local copy', true],
])(
  'keeps both campaigns’ entries after opening A again when A was %s',
  async (_how, offline) => {
    const { a, b, page } = await switchCampaign(offline);
    page.campaign.getState().appendActivityLogEntry(entry('second'));
    const expected = [
      [a, 'first'],
      [b, 'second'],
    ];
    expect(log(page)).toEqual(expected);

    await page.open(a);
    expect(page.campaign.getState().campaign?.name).toBe('A changed');
    await page.open(b);
    page.close();
    expect(page.campaign.getState().campaign?.id).toBe(b);
    expect(log(page)).toEqual(expected);

    const reloaded = openWindow();
    try {
      expect(log(reloaded)).toEqual(expected);
    } finally {
      reloaded.close();
    }
  },
);

it('uses the latest log from another window without bringing back entries that aged out', async () => {
  const { a, b, page } = await switchCampaign(true);
  const other = openWindow();
  await other.open(b);
  const recent = Array.from({ length: ACTIVITY_LOG_MAX_ENTRIES }, (_, n) =>
    entry('b-' + n),
  );
  other.campaign.getState().appendActivityLogEntry(...recent);
  const expected = recent.map(({ id }) => [b, id]);
  expect(log(other)).toEqual(expected);
  other.close();

  await page.open(a);
  expect(page.campaign.getState().campaign?.name).toBe('A changed');
  page.close();
  expect(log(page).length).toBe(ACTIVITY_LOG_MAX_ENTRIES);
  expect(log(page)).toEqual(expected);
});
