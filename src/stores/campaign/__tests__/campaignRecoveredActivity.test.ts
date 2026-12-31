/** Restoring one campaign must not rewind this browser's separate activity log. */
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import { CAMPAIGN_STORE_PERSIST_NAME } from '@/lib/campaign/persistence/lifecycleStorage';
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

function reloadedLog() {
  const page = openWindow();
  try {
    return log(page);
  } finally {
    page.close();
  }
}

it('keeps another window’s new entries and deletions through a save and late append', async () => {
  const { a, b, page } = await switchCampaign(false);
  const other = openWindow();
  await other.open(a);
  other.campaign.setState({ activityLog: [] });
  other.campaign.getState().appendActivityLogEntry(entry('trade'));
  other.close();

  // Saving changes to B can write the whole store before a trade is logged.
  page.rename('B changed');
  expect((await page.save()).status).toBe('saved');
  page.campaign.getState().appendActivityLogEntry(entry('trade'));
  page.close();
  expect(reloadedLog()).toEqual([
    [a, 'trade'],
    [b, 'trade'],
  ]);
});

function appendWhileFull(page: Page) {
  const { setItem } = Storage.prototype;
  const full = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (key === CAMPAIGN_STORE_PERSIST_NAME)
        throw new DOMException('Storage full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
  try {
    expect(() =>
      page.campaign.getState().appendActivityLogEntry(entry('pending')),
    ).toThrow(/storage is full/);
  } finally {
    full.mockRestore();
  }
}

it('retries an uncached entry without restoring older ones that expired in another window', async () => {
  const { a, b, page } = await switchCampaign(false);
  const other = openWindow();
  appendWhileFull(page);
  expect(log(page)).toEqual([
    [a, 'first'],
    [b, 'pending'],
  ]);
  const recent = Array.from({ length: ACTIVITY_LOG_MAX_ENTRIES }, (_, n) =>
    entry('b-' + n),
  );
  other.campaign.getState().appendActivityLogEntry(...recent);
  other.close();
  page.campaign.getState().appendActivityLogEntry(entry('later'));
  page.close();
  expect(reloadedLog()).toEqual([
    ...recent.slice(2).map(({ id }) => [b, id]),
    [b, 'pending'],
    [b, 'later'],
  ]);
});

it('keeps an uncached entry when the next write restores a campaign put aside', async () => {
  const { a, b, page } = await switchCampaign(true);
  const other = openWindow();
  appendWhileFull(page);
  other.campaign.getState().appendActivityLogEntry(entry('other'));
  other.close();

  await page.open(a);
  page.close();
  expect(page.campaign.getState().campaign?.name).toBe('A changed');
  const expected = [
    [a, 'first'],
    [b, 'other'],
    [b, 'pending'],
  ];
  expect(log(page)).toEqual(expected);
  expect(reloadedLog()).toEqual(expected);
});

it('keeps a new version of a removed entry from another window', async () => {
  const { a, page } = await switchCampaign(false);
  page.campaign.getState().appendActivityLogEntry(entry('remove'));
  const other = openWindow();
  await other.open(a);
  other.campaign
    .getState()
    .appendActivityLogEntry({ ...entry('first'), message: 'Corrected payout' });
  other.close();

  page.campaign.setState({ activityLog: [] });
  page.close();
  expect(reloadedLog()).toEqual([[a, 'first']]);
});
