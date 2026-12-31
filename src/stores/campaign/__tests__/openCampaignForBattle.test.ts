/** A battle's own address opens the battle's campaign, whichever was open. */
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';

import { uninstallCampaignPersistenceWiring } from '../campaignPersistenceWiring';
import { openCampaignForBattle } from '../openCampaignForBattle';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';

const usual = global.fetch;
const calls: string[] = [];
let saveStatus = 200;
let saveAnswer: Promise<void> | undefined;
let thirdAnswer: Promise<void> | undefined;

// Every answer is about the same campaign, so they share its root force.
const saved = buildPopulatedCampaign();

const record = (id: string) =>
  buildSerializedCampaign({ ...saved, id }, 'device', 4, {
    campaignId: id,
    units: [],
    pilots: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });

beforeEach(async () => {
  saveStatus = 200;
  saveAnswer = undefined;
  thirdAnswer = undefined;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const id = String(url).split('/').at(-1) ?? '';
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${id}`);
    if (method === 'PUT') await saveAnswer;
    if (id === 'third') await thirdAnswer;
    const status = method === 'PUT' ? saveStatus : 200;
    return {
      ok: status === 200,
      status,
      headers: new Headers(),
      json: async () =>
        status === 409
          ? {
              kind: 'conflict',
              reason: 'base-state-unavailable',
              recoveryAction: 'resync-to-active-head',
              conflictingFields: [],
              currentVersion: 5,
              current: { ...record(id), version: 5 },
            }
          : record(id),
    } as Response;
  }) as unknown as typeof fetch;
  await useCampaignPersistenceStore.getState().loadCampaign('first');
  calls.length = 0;
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  useCampaignPersistenceStore.getState().reset();
  useCampaignRosterStore.getState().reset();
  resetCampaignStore();
  localStorage.clear();
  global.fetch = usual;
});

const openId = () => useCampaignStore().getState().campaign?.id;

it('reads nothing for the campaign that is open', async () => {
  expect(await openCampaignForBattle('first')).toBe(true);
  expect(calls).toEqual([]);
});

it('reads another campaign once for everybody who asks', async () => {
  const answers = await Promise.all([
    openCampaignForBattle('second'),
    openCampaignForBattle('second'),
  ]);
  expect(answers).toEqual([true, true]);
  expect(calls.filter((call) => call === 'GET second')).toHaveLength(1);
  expect(openId()).toBe('second');
  expect(useCampaignRosterStore.getState().campaignId).toBe('second');
});

it.each([200, 422])(
  'sends the unsaved work of the open campaign first (answer %i)',
  async (status) => {
    saveStatus = status;
    useCampaignPersistenceStore.getState().markDirty();
    expect(await openCampaignForBattle('second')).toBe(true);
    const read = calls.indexOf('GET second');
    expect(calls.indexOf('PUT first')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('PUT first')).toBeLessThan(read);
    expect(calls).not.toContain('PUT second');
    expect(openId()).toBe('second');
  },
);

it('keeps the open campaign when its unsaved work was changed elsewhere', async () => {
  saveStatus = 409;
  const store = useCampaignStore();
  store.setState({
    campaign: { ...store.getState().campaign!, name: 'Changed here' },
  });
  useCampaignPersistenceStore.getState().markDirty();
  // Asking again must not lose the change either.
  for (const _ of [1, 2]) {
    expect(await openCampaignForBattle('second')).toBe(false);
    expect(calls).not.toContain('GET second');
    expect(store.getState().campaign?.name).toBe('Changed here');
    expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
  }
});

describe('a battle that waits for the save of the open campaign', () => {
  /** Asks for a battle of `second`; `first` is saved when `answer` is called. */
  async function waitingBattle() {
    let answer!: () => void;
    saveAnswer = new Promise((resolve) => (answer = resolve));
    useCampaignPersistenceStore.getState().markDirty();
    const battle = openCampaignForBattle('second');
    while (!calls.includes('PUT first')) await Promise.resolve();
    return { answer, battle };
  }
  const load = (id: string) =>
    useCampaignPersistenceStore.getState().loadCampaign(id);

  it.each(['opened', 'still being read'])(
    'leaves the campaign the player went to, %s when the save answers',
    async (when) => {
      const { answer, battle } = await waitingBattle();
      let read!: () => void;
      thirdAnswer = new Promise((resolve) => (read = resolve));
      const third = load('third');
      if (when === 'opened') {
        read();
        await third;
      }
      answer();
      expect(await battle).toBe(false);
      read();
      expect(await third).toBe(true);
      expect(openId()).toBe('third');
      expect(calls).not.toContain('GET second');
    },
  );

  it('leaves the open campaign to a battle of its own asked for later', async () => {
    const { answer, battle } = await waitingBattle();
    expect(await openCampaignForBattle('first')).toBe(true);
    answer();
    expect(await battle).toBe(false);
    expect(openId()).toBe('first');
  });

  it('opens only the last of two battles', async () => {
    const { answer, battle } = await waitingBattle();
    const last = openCampaignForBattle('third');
    answer();
    expect(await Promise.all([battle, last])).toEqual([false, true]);
    expect(openId()).toBe('third');
    expect(calls).not.toContain('GET second');
  });

  it('opens after a campaign that was being read before', async () => {
    const third = load('third');
    expect(await openCampaignForBattle('second')).toBe(true);
    expect(await third).toBe(true);
    expect(openId()).toBe('second');
  });
});
