/**
 * The browser's copy of the campaign is written when it would change, and
 * only then. A write left out must never be one that would have stored
 * something: not after a write the full storage refused, and not when another
 * window, or the player, changed the storage in between.
 */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { restoreTradeCampaign } from '@/stores/campaign/restoreTradeCampaign';
import { noteServerRoster } from '@/stores/campaign/storedRosterCopy';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createMissionsStore } from '@/stores/campaign/useMissionsStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { createMission } from '@/types/campaign/Mission';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const KEY = 'campaign-store';
const ROSTER_KEY = 'campaign-roster-store';
const write = Storage.prototype.setItem;

/** Notes every key written; one named in `refused` is refused for want of room. */
function watchWrites() {
  const keys: string[] = [];
  const refused = new Set<string>();
  jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (refused.has(key)) {
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      }
      keys.push(key);
      write.call(this, key, value);
    });
  return {
    refused,
    count: (key: string) => keys.filter((each) => each === key).length,
  };
}

const result = (matchId: string) =>
  ({
    matchId,
    contractId: null,
    scenarioId: 's',
    unitDeltas: [],
  }) as unknown as ICombatOutcome;

/** The queued battle results a reload of the page finds. */
function queuedAfterReload(): string[] {
  resetCampaignStore();
  return getCampaignStore()
    .getState()
    .pendingBattleOutcomes.map(({ matchId }) => matchId);
}

/** A store with a campaign the browser holds, and the text it holds. */
function storedCampaign() {
  const store = getCampaignStore();
  store.getState().createCampaign('Stored Co.', 'mercenary');
  return { store, text: localStorage.getItem(KEY)! };
}

beforeEach(() => {
  localStorage.clear();
  resetCampaignStore();
});
afterEach(() => {
  jest.restoreAllMocks();
  resetCampaignStore();
});

it('does not write the campaign again when no saved field changed', () => {
  const { store, text } = storedCampaign();
  const writes = watchWrites();

  store.setState({ dayAdvanceInFlight: true });
  store.setState({ outcomeApplyErrors: { m: 'e' } });
  store.setState({ dayAdvanceInFlight: false });

  expect(writes.count(KEY)).toBe(0);
  expect(localStorage.getItem(KEY)).toBe(text);
  // Every saved field on its own is a reason to write.
  const { campaign } = store.getState();
  const changes = [
    { campaign: { ...campaign!, name: 'Renamed' } },
    { pendingBattleOutcomes: [result('m1')] },
    { processedBattleIds: ['m0'] },
    { reviewedBattleIds: { m0: 5 } },
    { activityLog: [{ id: 'a' } as never] },
    { cachedCampaignKey: { instanceId: 'i', revision: 3 } },
    { pendingWrite: { campaignId: campaign!.id } as never },
  ];
  changes.forEach((change, index) => {
    const before = localStorage.getItem(KEY);
    store.setState(change);
    expect(writes.count(KEY)).toBe(index + 1);
    expect(localStorage.getItem(KEY)).not.toBe(before);
  });
});

it('stores a battle result with the next change after a full storage refused it', () => {
  const { store } = storedCampaign();
  const { refused } = watchWrites();
  refused.add(KEY);
  expect(() => store.getState().enqueueOutcome(result('m1'))).toThrow();
  // Refused again while there is still no room.
  expect(() => store.setState({})).toThrow();

  refused.clear();
  store.setState({});

  expect(queuedAfterReload()).toEqual(['m1']);
});

it('refuses a day while a battle result does not fit, and keeps the result', async () => {
  const { store } = storedCampaign();
  const day = store.getState().campaign!.currentDate;
  const { refused } = watchWrites();
  refused.add(KEY);
  expect(() => store.getState().enqueueOutcome(result('m1'))).toThrow();

  expect(await store.getState().advanceDay()).toBeNull();

  expect(store.getState().campaign!.currentDate).toEqual(day);
  expect(store.getState().dayAdvanceInFlight).toBe(false);
  expect(store.getState().pendingBattleOutcomes).toHaveLength(1);
});

it.each([
  ['removed', () => localStorage.removeItem(KEY)],
  ['cleared', () => localStorage.clear()],
  ['replaced by another window', () => localStorage.setItem(KEY, '{}')],
  [
    'moved to a slot for newer rules',
    () =>
      localStorage.setItem(
        `${KEY}.lifecycle`,
        JSON.stringify({ stamp: 1, campaignId: 'c', value: '{}' }),
      ),
  ],
])('writes the campaign again when the copy was %s', (_how, change) => {
  const { store, text } = storedCampaign();
  change();
  const writes = watchWrites();

  store.setState({});

  expect(writes.count(KEY)).toBe(1);
  expect(JSON.parse(localStorage.getItem(KEY)!).state).toEqual(
    JSON.parse(text).state,
  );
});

it('writes the missions only when one changed or a write was refused', () => {
  const store = createMissionsStore('c1');
  const mission = createMission({ id: 'm1', name: 'One' } as never);
  const writes = watchWrites();
  const add = store.getState().addMission;
  const stored = () =>
    JSON.parse(localStorage.getItem('missions-c1')!).state.missions;

  add(mission);
  add(mission);
  expect(writes.count('missions-c1')).toBe(1);

  const renamed = { ...mission, name: 'Two' };
  writes.refused.add('missions-c1');
  expect(() => add(renamed)).toThrow();
  expect(stored()).toEqual([['m1', expect.objectContaining({ name: 'One' })]]);

  writes.refused.clear();
  add(renamed);
  expect(stored()).toEqual([['m1', expect.objectContaining({ name: 'Two' })]]);
});

it('writes that the stored roster is behind, and that it is not any more, although nothing else changed', () => {
  const { store } = storedCampaign();
  const { id } = store.getState().campaign!;
  const { count, refused } = watchWrites();
  const initRoster = () => useCampaignRosterStore.getState().initRoster(id);
  const lag = () => JSON.parse(localStorage.getItem(KEY)!).state.rosterLag;

  refused.add(ROSTER_KEY);
  expect(initRoster).toThrow();
  store.setState({});
  expect(lag()).toBe('page');

  // The next page keeps it: what is stored beside the campaign is still old.
  resetCampaignStore();
  const reopened = getCampaignStore();
  reopened.setState({});
  expect(lag()).toBe('page');

  // This page then shows and stores the server's roster.
  noteServerRoster();
  refused.clear();
  initRoster();
  reopened.setState({});
  expect(lag()).toBeUndefined();

  const before = count(KEY);
  reopened.setState({});
  expect(count(KEY)).toBe(before);
});

it.each([
  { reason: 'an earlier edit', dirty: true },
  { reason: 'a campaign with no server copy', baseVersion: 0 },
  { reason: 'a campaign awaiting adoption', legacyUnadopted: true },
  { reason: 'another campaign', otherCampaign: true },
  { reason: 'another window', otherWindow: true },
])(
  'keeps the stored copy of $reason when a trade rollback will not fit',
  ({
    dirty = false,
    baseVersion = 1,
    legacyUnadopted = false,
    otherCampaign = false,
    otherWindow = false,
  }) => {
    const { store } = storedCampaign();
    const campaign = store.getState().campaign!;
    const id = campaign.id;
    const marker = { campaignId: id, baseVersion, editSeq: 1 };
    store.setState({
      campaign: { ...campaign, name: 'Edited before the trade' },
      cachedCampaignKey: baseVersion
        ? { instanceId: 'host', revision: baseVersion }
        : null,
      pendingWrite: marker,
    });
    const writerKey = 'open-campaign-writer';
    if (otherWindow) {
      const writer = JSON.parse(localStorage.getItem(writerKey)!);
      localStorage.setItem(
        writerKey,
        JSON.stringify({ ...writer, window: 'other', stamp: 'new' }),
      );
    }
    const text = localStorage.getItem(KEY);
    const writer = localStorage.getItem(writerKey);
    expect(JSON.parse(text!).state.pendingWrite).toEqual(marker);

    restoreTradeCampaign(
      id,
      {
        campaignId: otherCampaign ? 'other' : id,
        baseVersion,
        dirty,
        legacyUnadopted,
      },
      () => clientSafeStorage.setItem(KEY, 'x'.repeat(5_000_000)),
    );

    expect(JSON.parse(localStorage.getItem(KEY)!).state.pendingWrite).toEqual(
      marker,
    );
    expect(localStorage.getItem(KEY)).toBe(text);
    expect(localStorage.getItem(writerKey)).toBe(writer);
  },
);
