/**
 * An answer that arrives after its campaign was left. It must change nothing
 * the page knows about the campaign that is open now, and the change it answers
 * must be there when its own campaign is opened again.
 */
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  fakeServer,
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

type Window = ReturnType<typeof openWindow>;
type Answer = Response | Error;

interface IHeld {
  /** Settles when the request has left the page. */
  readonly reached: Promise<void>;
  /** Lets the server take the request, and its answer or `instead` arrive. */
  readonly release: (instead?: Answer) => Promise<void>;
}

const settle = () => jest.advanceTimersByTimeAsync(0);
const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const row = (id: string) => rows.get(id)!;
const page = (w: Window) => w.persistence.getState();
const openName = (w: Window) => w.campaign.getState().campaign?.name;

let holds: { matches: (url: string, method: string) => boolean; take: Taker }[];
type Taker = (serve: () => Promise<Response>) => Promise<Response>;
/** Every PUT sent: the campaign it was addressed to and the one it held. */
let puts: { to: string; holds: string }[];

/**
 * Holds the next `method` request of `id`. A `stored` one reaches the server at
 * once and only its answer is late.
 */
function hold(id: string, method: string, stored = false): IHeld {
  let arrive!: () => void;
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  let answer!: (instead?: Answer) => void;
  const answered = new Promise<Answer | undefined>((resolve) => {
    answer = resolve;
  });
  holds.push({
    matches: (url, sent) => sent === method && url.includes(id),
    take: async (serve) => {
      const early = stored ? await serve() : undefined;
      arrive();
      const instead = await answered;
      if (instead instanceof Error) throw instead;
      return instead ?? early ?? serve();
    },
  });
  return {
    reached,
    release: async (instead) => {
      answer(instead);
      await settle();
    },
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  server.down = false;
  holds = [];
  puts = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'PUT') {
      const { envelope } = JSON.parse(String(init?.body));
      puts.push({ to: url.split('/').at(-1)!, holds: envelope.campaignId });
    }
    const serve = () => fakeServer(input, init);
    const index = holds.findIndex((one) => one.matches(url, method));
    return index < 0 ? serve() : holds.splice(index, 1)[0].take(serve);
  });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const conflictWith = (id: string, name: string): Response => {
  const stored = row(id);
  const current = {
    ...stored,
    version: stored.version + 1,
    body: { ...stored.body, name },
  };
  rows.set(id, current);
  return reply(409, {
    kind: 'conflict',
    reason: 'base-state-unavailable',
    recoveryAction: 'resync-to-active-head',
    conflictingFields: [],
    currentVersion: current.version,
    current,
  });
};

/** Two saved campaigns, the first one open. */
async function twoCampaigns() {
  const b = await newCampaign('B');
  const a = await newCampaign('A');
  const w = openWindow();
  await w.open(a);
  puts = [];
  return { a, b, w };
}

/** A is changed and being saved when B is opened and changed. */
async function leftWhileSaving(stored = false) {
  const { a, b, w } = await twoCampaigns();
  w.rename('A changed');
  const save = hold(a, 'PUT', stored);
  const result = w.save();
  await save.reached;
  await w.open(b);
  w.rename('B changed');
  return { a, b, w, save, result };
}

/** What the page and its storage know about the open campaign. */
const known = (w: Window) => ({
  page: JSON.stringify(page(w)),
  stored: localStorage.getItem('campaign-store'),
  roster: w.roster.getState().campaignId,
});

const failures: [string, (a: string) => Answer][] = [
  ['an error it can get past', () => reply(503, {})],
  ['an error it cannot get past', () => reply(400, {})],
  [
    'a refusal',
    () =>
      reply(422, { kind: 'refused', code: 'NO', reason: 'NO', error: 'No.' }),
  ],
  ['a lost connection', () => new TypeError('Failed to fetch')],
];

describe('a save that is answered after another campaign was opened', () => {
  it.each<[string, (a: string) => Answer | undefined]>([
    ['success', () => undefined],
    ['a conflict', (a) => conflictWith(a, 'From elsewhere')],
    ...failures,
  ])(
    'changes nothing about the open one on %s, and that one is saved',
    async (_what, answer) => {
      const { a, b, w, save } = await leftWhileSaving();
      const before = known(w);
      w.toast.mockClear();

      await save.release(answer(a));

      expect(known(w)).toEqual(before);
      expect(w.toast).not.toHaveBeenCalled();
      await pass(2000);
      expect(page(w)).toMatchObject({ campaignId: b, saveState: 'saved' });
      expect(puts).toEqual([
        { to: a, holds: a },
        { to: b, holds: b },
      ]);
      expect(row(b).body.name).toBe('B changed');

      w.rename('B changed again');
      const reloaded = openWindow();
      await reloaded.open(b);
      expect(openName(reloaded)).toBe('B changed again');
    },
  );

  it('keeps a stored change without a conflict, also when another device moved on', async () => {
    const { a, w, save, result } = await leftWhileSaving();
    await save.release();
    await expect(result).resolves.toMatchObject({ status: 'saved' });
    await pass(2000);
    conflictWith(a, 'From another device');

    await w.open(a);
    expect(page(w).saveState).toBe('saved');
    expect(openName(w)).toBe('From another device');
  });

  it('shows a stored change when its campaign is opened again', async () => {
    const { a, w, save } = await leftWhileSaving();
    await save.release();
    await w.open(a);
    expect(page(w)).toMatchObject({ saveState: 'saved', dirty: false });
    expect(openName(w)).toBe('A changed');
  });

  it('still keeps an edit that was made after the save had left', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    const save = hold(a, 'PUT');
    void w.save();
    await save.reached;
    w.rename('A changed twice');
    await w.open(b);
    await save.release();

    await w.open(a);
    expect(openName(w)).toBe('A changed twice');
    await pass(2000);
    expect(row(a).body.name).toBe('A changed twice');
  });

  it.each(failures)(
    'keeps the change after %s and sends it when its campaign is opened again',
    async (_what, answer) => {
      const { a, w, save } = await leftWhileSaving();
      await save.release(answer(a));
      await pass(2000);

      await w.open(a);
      expect(openName(w)).toBe('A changed');
      await pass(2000);
      expect(page(w).saveState).toBe('saved');
      expect(row(a).body.name).toBe('A changed');
    },
  );

  it('lets the player decide a conflict when its campaign is opened again', async () => {
    const { a, w, save } = await leftWhileSaving();
    await save.release(conflictWith(a, 'From elsewhere'));
    await pass(2000);

    await w.open(a);
    expect(openName(w)).toBe('A changed');
    expect(page(w)).toMatchObject({ campaignId: a, saveState: 'conflict' });
  });

  it.each([
    ['was stored before', true],
    ['is stored after', false],
  ])(
    'settles a campaign opened again meanwhile when the save %s that',
    async (_when, stored) => {
      const { a, b, w, save } = await leftWhileSaving(stored);
      await w.open(a);
      expect(openName(w)).toBe('A changed');
      await save.release();
      await pass(5000);
      expect(page(w)).toMatchObject({
        campaignId: a,
        saveState: 'saved',
        dirty: false,
      });
      w.rename('A changed once more');
      await pass(2000);
      expect(page(w).saveState).toBe('saved');
      expect(row(a).body.name).toBe('A changed once more');

      await w.open(b);
      await pass(2000);
      expect(row(b).body.name).toBe('B changed');
    },
  );

  it.each(failures)(
    'saves a campaign opened again before %s arrived',
    async (_what, answer) => {
      const { a, w, save } = await leftWhileSaving();
      await w.open(a);
      const before = known(w);
      await save.release(answer(a));
      expect(known(w)).toEqual(before);
      await pass(2000);
      expect(page(w).saveState).toBe('saved');
      expect(row(a).body.name).toBe('A changed');
    },
  );
});

describe('a co-op save that is answered after another campaign was opened', () => {
  async function hostedAndLeft() {
    const { a, b, w } = await twoCampaigns();
    await w.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('match-1', 'ROOM01'),
    });
    const save = hold(a, 'PUT');
    const change = w.campaign.getState().updateCampaign({ name: 'A changed' });
    await save.reached;
    await w.open(b);
    w.rename('B changed');
    w.toast.mockClear();
    return { a, b, w, save, change };
  }

  it.each<[string, (a: string) => Answer]>([
    ['a conflict', (a) => conflictWith(a, 'From elsewhere')],
    ...failures,
  ])('puts back no campaign on %s, and says so', async (_what, answer) => {
    const { a, b, w, save, change } = await hostedAndLeft();
    const before = known(w);
    await save.release(answer(a));
    await change;
    expect(known(w)).toEqual(before);
    expect(openName(w)).toBe('B changed');
    expect(w.toast).toHaveBeenCalledTimes(1);
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
  });

  it('does not report a change saved that still waited when it was left', async () => {
    const { a, b, w } = await twoCampaigns();
    await w.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('match-1', 'ROOM01'),
    });
    const save = hold(a, 'PUT');
    const store = w.campaign.getState();
    void store.updateCampaign({ name: 'A changed' });
    await save.reached;
    const second = store.updateCampaign({ description: 'second' });
    await w.open(b);
    puts = [];
    await save.release();

    await expect(second).resolves.toMatchObject({ committed: false });
    expect(w.toast).toHaveBeenCalledTimes(1);
    expect(puts).toEqual([]);
    expect(openName(w)).toBe('B');
  });

  it('shows the stored change in a campaign opened again too early', async () => {
    const { a, w, save } = await hostedAndLeft();
    await w.open(a);
    expect(openName(w)).toBe('A');
    await save.release();
    expect(openName(w)).toBe('A changed');
    await w.campaign.getState().updateCampaign({ description: 'and on' });
    expect(row(a).body).toMatchObject({
      name: 'A changed',
      description: 'and on',
    });
  });
});

describe('other answers that arrive after another campaign was opened', () => {
  it('ignores the read after a page that was hidden came back', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    page(w).flushPendingMutations();
    await settle();
    const read = hold(a, 'GET');
    page(w).reconcileAfterDiscardFlush();
    await read.reached;
    await w.open(b);
    w.rename('B changed');
    const before = known(w);

    await read.release();
    expect(known(w)).toEqual(before);
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
    await w.open(a);
    expect(page(w)).toMatchObject({ campaignId: a, saveState: 'saved' });
    expect(openName(w)).toBe('A changed');
  });

  it.each([
    ['stored', () => undefined],
    ['refused', () => reply(422, { kind: 'refused', code: 'NO', error: 'No' })],
    ['lost', () => new TypeError('Failed to fetch')],
  ])('ignores an adoption that was %s', async (_what, answer) => {
    const { a, b } = await twoCampaigns();
    const old = row(a);
    rows.delete(a);
    const w = openWindow();
    await w.open(a);
    expect(page(w).legacyUnadopted).toBe(true);
    const adopt = hold(`${a}/adopt`, 'POST');
    const adopted = page(w).adoptLegacyCampaign();
    await adopt.reached;
    await w.open(b);
    w.rename('B changed');
    const before = known(w);

    await adopt.release(answer() ?? reply(201, old));
    await expect(adopted).resolves.toBe(_what === 'stored');
    expect(known(w)).toEqual(before);
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
  });

  it.each([
    ['success', () => undefined],
    ['an error', () => reply(500, {})],
  ])('ignores the read of a committed command on %s', async (_what, answer) => {
    const { a, b, w } = await twoCampaigns();
    const read = hold(a, 'GET');
    const refreshed = page(w).refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: a },
    });
    await read.reached;
    await w.open(b);
    w.rename('B changed');
    const before = known(w);

    await read.release(answer());
    await expect(refreshed).resolves.toBe(false);
    expect(known(w)).toEqual(before);
    expect(openName(w)).toBe('B changed');
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
  });

  it.each([
    ['success', () => undefined],
    ['an error', () => reply(500, {})],
  ])('ignores an older opening on %s', async (_what, answer) => {
    const { a, b, w } = await twoCampaigns();
    const c = await newCampaign('C');
    await w.open(a);
    const read = hold(c, 'GET');
    void w.open(c);
    await read.reached;
    await w.open(b);
    w.rename('B changed');
    const before = known(w);

    await read.release(answer());
    expect(known(w)).toEqual(before);
    expect(openName(w)).toBe('B changed');
  });

  it('does not open the left campaign again after a resync', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    const save = hold(a, 'PUT');
    const resynced = page(w).resyncToServer();
    await save.reached;
    await w.open(b);
    await save.release();
    await expect(resynced).resolves.toBe(false);
    expect(openName(w)).toBe('B');
    expect(page(w).campaignId).toBe(b);
  });
});

it('keeps a change that waits for a decision through a reload', async () => {
  const { a, b, w } = await twoCampaigns();
  server.down = true;
  w.rename('A changed');
  await w.save();
  server.down = false;
  await w.open(b);
  conflictWith(a, 'From elsewhere');
  await w.open(a);
  expect(page(w)).toMatchObject({ campaignId: a, saveState: 'conflict' });

  const reloaded = openWindow();
  await reloaded.open(a);
  expect(page(reloaded).saveState).toBe('conflict');
  expect(openName(reloaded)).toBe('A changed');
});

it.each(failures)(
  'keeps the change of the open campaign through a reload after %s',
  async (_what, answer) => {
    const { a, w } = await twoCampaigns();
    const save = hold(a, 'PUT');
    w.rename('A changed');
    const result = w.save();
    await save.reached;
    await save.release(answer(a));
    await result;
    expect(page(w).saveState).toBe('error');

    const reloaded = openWindow();
    await reloaded.open(a);
    expect(openName(reloaded)).toBe('A changed');
    await pass(2000);
    expect(row(a).body.name).toBe('A changed');
  },
);
