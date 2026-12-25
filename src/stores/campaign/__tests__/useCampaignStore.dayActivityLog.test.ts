/**
 * Every store write puts the whole campaign into browser storage, so a day adds
 * all its activity lines in one: the log they leave is the one that adding them
 * in turn leaves.
 */

import type { IDayEvent } from '@/lib/campaign/dayPipeline';

import {
  _resetDayPipeline,
  DayPhase,
  getDayPipeline,
} from '@/lib/campaign/dayPipeline';
import {
  _resetBuiltinRegistration,
  registerBuiltinProcessors,
} from '@/lib/campaign/processors';
import { ACTIVITY_LOG_MAX_ENTRIES } from '@/types/campaign/ActivityLog';

import { campaignDayStores } from '../campaignDayStores';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { createCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const event = (
  type: string,
  description: string,
  data?: Record<string, unknown>,
): IDayEvent => ({ type, description, severity: 'info', data });

const news = (count: number, day = 'today'): IDayEvent[] =>
  Array.from({ length: count }, (_, n) =>
    event('personnel_news', `${day} ${n}`),
  );

/** A campaign whose coming days bring just these events. */
function campaignWithDays(...days: readonly (readonly IDayEvent[])[]) {
  const store = createCampaignStore();
  store.getState().createCampaign('Log Co.', 'mercenary');
  useCampaignRosterStore.getState().initRoster(store.getState().campaign!.id);

  _resetDayPipeline();
  _resetBuiltinRegistration();
  registerBuiltinProcessors(campaignDayStores);
  const pipeline = getDayPipeline();
  pipeline.getProcessors().forEach(({ id }) => pipeline.unregister(id));
  let next = 0;
  pipeline.register({
    id: 'scripted-day',
    phase: DayPhase.EVENTS,
    displayName: 'Scripted day',
    process: (campaign) => ({ campaign, events: [...(days[next++] ?? [])] }),
  });
  return store;
}

const messages = (store: ReturnType<typeof createCampaignStore>) =>
  store.getState().activityLog.map(({ message }) => message);

/** The log of the campaign as browser storage holds it. */
const storedMessages = () =>
  (
    JSON.parse(localStorage.getItem('campaign-store')!) as {
      state: { activityLog: { message: string }[] };
    }
  ).state.activityLog.map(({ message }) => message);

/** How often the next day's step writes the campaign store to browser storage. */
async function storageWrites(
  store: ReturnType<typeof createCampaignStore>,
): Promise<number> {
  const setItem = jest.spyOn(Storage.prototype, 'setItem');
  expect(await store.getState().advanceDay()).not.toBeNull();
  const writes = setItem.mock.calls.filter(([key]) => key === 'campaign-store');
  setItem.mockRestore();
  return writes.length;
}

afterEach(() => {
  _resetDayPipeline();
  _resetBuiltinRegistration();
  localStorage.clear();
});

it('writes a day of many lines to browser storage as often as a day of one', async () => {
  const store = campaignWithDays(news(1, 'quiet'), news(50, 'busy'));
  const quiet = await storageWrites(store);
  expect(quiet).toBeGreaterThan(0);
  expect(await storageWrites(store)).toBe(quiet);
  expect(storedMessages()).toHaveLength(51);
});

it('changes the log once for each day of a week', async () => {
  const store = campaignWithDays(
    ...Array.from({ length: 7 }, (_, day) => news(5, `day ${day}`)),
  );
  let changes = 0;
  store.subscribe((now, before) => {
    if (now.activityLog !== before.activityLog) changes += 1;
  });
  await store.getState().advanceDays(7);
  expect(messages(store)).toHaveLength(35);
  expect(changes).toBe(7);
});

it('leaves the log alone on a day without lines', async () => {
  const store = campaignWithDays([]);
  const { activityLog } = store.getState();
  await store.getState().advanceDay();
  expect(store.getState().activityLog).toBe(activityLog);
});

it('keeps the last line of an id, in its latest place, within a day and across days', async () => {
  const blocked = event('repair_blocked', 'blocked');
  const battle = (words: string) =>
    event('post_battle_applied', words, { matchId: 'm1' });
  const store = campaignWithDays(
    [blocked, battle('first report'), ...news(1), battle('second report')],
    [event('personnel_news', 'next day'), blocked],
  );

  await store.getState().advanceDay();
  expect(messages(store)).toEqual(['blocked', 'today 0', 'second report']);

  await store.getState().advanceDay();
  expect(messages(store)).toEqual([
    'today 0',
    'second report',
    'next day',
    'blocked',
  ]);
  expect(storedMessages()).toEqual(messages(store));
});

it('keeps the latest lines of a day that has more than the log holds', async () => {
  const store = campaignWithDays(
    news(3, 'earlier'),
    news(ACTIVITY_LOG_MAX_ENTRIES + 20),
  );
  await store.getState().advanceDay();
  await store.getState().advanceDay();
  expect(messages(store)).toEqual(
    news(ACTIVITY_LOG_MAX_ENTRIES + 20)
      .slice(20)
      .map(({ description }) => description),
  );
});
