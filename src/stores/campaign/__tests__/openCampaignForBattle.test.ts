/** A battle's own address opens the battle's campaign, whichever was open. */
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';

import { uninstallCampaignPersistenceWiring } from '../campaignPersistenceWiring';
import { openCampaignForBattle } from '../openCampaignForBattle';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';

/** What the last step of every load, after its campaign opened, waits for. */
let mockLoadEnd: Promise<void> | undefined;
jest.mock('../campaignCombatStateMigration', () => ({
  ensureCampaignCombatStateMigration: () => mockLoadEnd ?? Promise.resolve(),
}));

const usual = global.fetch;
const calls: string[] = [];
let saveStatus = 200;
let saveAnswer: Promise<void> | undefined;
/** What `third` and `second` wait for before they are read. */
let thirdAnswer: Promise<void> | undefined;
let secondAnswer: Promise<void> | undefined;
let thirdStatus = 200;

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
  thirdAnswer = secondAnswer = mockLoadEnd = undefined;
  thirdStatus = 200;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const id = String(url).split('/').at(-1) ?? '';
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${id}`);
    if (method === 'PUT') await saveAnswer;
    if (id === 'third') await thirdAnswer;
    if (id === 'second') await secondAnswer;
    const status =
      method === 'PUT' ? saveStatus : id === 'third' ? thirdStatus : 200;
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

  it('opens nothing after a later campaign that could not be read', async () => {
    const { answer, battle } = await waitingBattle();
    thirdStatus = 500;
    expect(await load('third')).toBe(false);
    answer();
    expect(await battle).toBe(false);
    expect(openId()).toBe('first');
    expect(calls).not.toContain('GET second');
  });

  it.each([200, 500])(
    'does not come back with its campaign after another one (answer %i)',
    async (status) => {
      const { answer, battle } = await waitingBattle();
      thirdStatus = status;
      expect(await load('third')).toBe(status === 200);
      expect(await load('second')).toBe(true);
      answer();
      expect(await battle).toBe(false);
      expect(openId()).toBe('second');
    },
  );

  it('goes on when its campaign was opened on its own page meanwhile', async () => {
    const { answer, battle } = await waitingBattle();
    expect(await load('second')).toBe(true);
    answer();
    expect(await battle).toBe(true);
    expect(openId()).toBe('second');
  });

  it('still opens when the open campaign was read again meanwhile', async () => {
    const { answer, battle } = await waitingBattle();
    expect(await load('first')).toBe(true);
    answer();
    expect(await battle).toBe(true);
    expect(openId()).toBe('second');
  });

  it('opens when it is asked for again after another campaign', async () => {
    const { answer, battle } = await waitingBattle();
    const third = load('third');
    const again = openCampaignForBattle('second');
    answer();
    expect(await Promise.all([battle, third, again])).toEqual([
      false,
      true,
      true,
    ]);
    expect(openId()).toBe('second');
  });
});

it('does not come back with its campaign while its own load ends', async () => {
  let end!: () => void;
  mockLoadEnd = new Promise((resolve) => (end = resolve));
  const opens = async (id: string) => {
    for (let turn = 0; turn < 1000 && openId() !== id; turn += 1)
      await Promise.resolve();
    expect(openId()).toBe(id);
  };
  const battle = openCampaignForBattle('second');
  await opens('second');
  const { loadCampaign } = useCampaignPersistenceStore.getState();
  const third = loadCampaign('third');
  await opens('third');
  const back = loadCampaign('second');
  await opens('second');
  end();
  expect(await battle).toBe(false);
  await Promise.all([third, back]);
});

describe('the open campaign is asked for while a battle reads another one', () => {
  const persistence = () => useCampaignPersistenceStore.getState();

  /** `second` is being read for a battle; `read` lets its answer arrive. */
  async function readingBattle() {
    let read!: () => void;
    secondAnswer = new Promise((resolve) => (read = resolve));
    const battle = openCampaignForBattle('second');
    while (!calls.includes('GET second')) await Promise.resolve();
    return { read, battle };
  }

  it('keeps it open, as saved as before', async () => {
    const { read, battle } = await readingBattle();
    expect(await openCampaignForBattle('first')).toBe(true);
    expect(persistence().saveState).toBe('saved');
    read();
    expect(await battle).toBe(false);
    expect(openId()).toBe('first');
    expect(persistence().saveState).toBe('saved');
    expect(calls).not.toContain('GET first');
  });

  it('keeps its unsaved change, and tries the failed save again', async () => {
    jest.useFakeTimers();
    try {
      saveStatus = 503;
      const store = useCampaignStore();
      store.setState({
        campaign: { ...store.getState().campaign!, name: 'Changed here' },
      });
      persistence().markDirty();
      const { read, battle } = await readingBattle();
      expect(await openCampaignForBattle('first')).toBe(true);
      expect(persistence()).toMatchObject({ saveState: 'error', dirty: true });
      read();
      expect(await battle).toBe(false);
      expect(store.getState().campaign?.name).toBe('Changed here');
      calls.length = 0;
      await jest.advanceTimersByTimeAsync(60_000);
      expect(calls).toContain('PUT first');
    } finally {
      jest.useRealTimers();
    }
  });

  it('is not left waiting by its own read from before', async () => {
    let read!: () => void;
    secondAnswer = new Promise((resolve) => (read = resolve));
    const own = persistence().loadCampaign('first');
    const other = persistence().loadCampaign('second');
    expect(await openCampaignForBattle('first')).toBe(true);
    read();
    expect(await Promise.all([own, other])).toEqual([false, false]);
    expect(openId()).toBe('first');
    expect(persistence().saveState).toBe('saved');
  });
});
