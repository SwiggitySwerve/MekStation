/**
 * An edit made while a save is on its way, in a tab that is then hidden. The
 * page-close save takes the place of the automatic one, and the server refuses
 * it if the save on its way came first: back in the tab the edit is still owed.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import { registerCampaignStoreAccessor } from '../campaignStoreAccessor';
import {
  __resetCampaignPersistenceCoordinationForTests,
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

interface MockCampaignStore {
  campaign: ICampaign;
}

interface Save {
  readonly keepalive: boolean;
  readonly envelope: SerializedCampaign;
  readonly baseVersion: number;
  readonly answer: () => void;
}

const persistence = () => useCampaignPersistenceStore.getState();
const settle = () => jest.advanceTimersByTimeAsync(0);
const pause = () => jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);

let live: StoreApi<MockCampaignStore>;
/** Every save sent, the unanswered ones too. */
let saves: Save[];
/** What the server stores. */
let stored: { version: number; name: string };

function edit(name: string): void {
  const { campaign } = live.getState();
  live.setState({ campaign: { ...campaign, name } });
}

function show(state: DocumentVisibilityState): void {
  jest.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

const names = () => saves.map(({ envelope }) => envelope.body.name);

/** Open a campaign the server has at version 0. */
function open(id: string): void {
  live.setState({ campaign: { ...buildPopulatedCampaign(), id } });
  persistence().reset();
  persistence().initializeCreatedCampaign(id);
}

beforeEach(async () => {
  jest.useFakeTimers();
  saves = [];
  stored = { version: 0, name: '' };
  live = createStore<MockCampaignStore>(() => ({
    campaign: buildPopulatedCampaign(),
  }));
  registerCampaignStoreAccessor(
    (() => live) as unknown as Parameters<
      typeof registerCampaignStoreAccessor
    >[0],
  );
  useCampaignRosterStore.setState({ campaignId: null });
  __resetCampaignPersistenceCoordinationForTests();
  open('campaign');
  // Takes a save at the stored version, when the test lets it answer.
  jest.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
    const { envelope, baseVersion } = JSON.parse(String(init?.body)) as Save;
    return new Promise((resolve) => {
      const answer = (): void => {
        const taken = baseVersion === stored.version;
        if (taken) {
          stored = { version: baseVersion + 1, name: envelope.body.name };
        }
        resolve({
          ok: taken,
          status: taken ? 200 : 409,
          json: async () => ({ ...envelope, version: stored.version }),
        } as Response);
      };
      const keepalive = init?.keepalive === true;
      saves.push({ keepalive, envelope, baseVersion, answer });
    });
  });
  installCampaignPersistenceWiring();

  edit('first');
  await pause();
  edit('second');
  show('hidden');
  expect(saves.map(({ keepalive }) => keepalive)).toEqual([false, true]);
  saves[0]!.answer();
  saves[1]!.answer();
  await settle();
  expect(stored).toEqual({ version: 1, name: 'first' });
  expect(persistence().dirty).toBe(true);
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  persistence().reset();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('saves the edit back in the tab, once', async () => {
  show('visible');
  await pause();
  expect(names()).toEqual(['first', 'second', 'second']);
  saves[2]!.answer();
  await settle();

  expect(stored).toEqual({ version: 2, name: 'second' });
  expect(persistence()).toMatchObject({ dirty: false, saveState: 'saved' });
  show('hidden');
  show('visible');
  await pause();
  expect(saves).toHaveLength(3);
});

it('starts no second save beside one that is running', async () => {
  void persistence().saveCampaign();
  await settle();
  expect(saves).toHaveLength(3);
  show('visible');
  await pause();
  expect(saves).toHaveLength(3);
  saves[2]!.answer();
  await pause();
  expect(saves).toHaveLength(3);
  expect(persistence().dirty).toBe(false);
});

it('leaves it to a save that runs before its turn', async () => {
  show('visible');
  void persistence().saveCampaign();
  await settle();
  saves[2]!.answer();
  await pause();
  expect(saves).toHaveLength(3);
  expect(persistence().dirty).toBe(false);
});

it('waits no longer when the tab is hidden and shown again', async () => {
  show('visible');
  await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS / 2);
  show('hidden');
  show('visible');
  await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS / 2);
  expect(saves).toHaveLength(3);
});

it('sends nothing for a campaign that was left', async () => {
  show('visible');
  open('next');
  await pause();
  expect(saves).toHaveLength(2);
});
