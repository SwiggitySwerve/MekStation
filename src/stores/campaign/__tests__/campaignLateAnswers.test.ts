/**
 * An answer that arrives after its campaign was left. It must change nothing
 * the page knows about the campaign that is open now, and the change it answers
 * must be there when its own campaign is opened again.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { createCoopCampaignMatch } from '@/lib/campaign/coop/createCoopCampaignMatch';
import { mintCoopCredential } from '@/lib/campaign/coop/localSeatCredentialStore';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  channels,
  FakeChannel,
  fakeServer,
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/lib/campaign/coop/createCoopCampaignMatch', () => ({
  createCoopCampaignMatch: jest.fn(),
}));
jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  mintCoopCredential: jest.fn(),
  rememberCoopCredential: jest.fn(),
}));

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
/** Every other request sent. */
let asked: string[];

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
  asked = [];
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'PUT') {
      const { envelope } = JSON.parse(String(init?.body));
      puts.push({ to: url.split('/').at(-1)!, holds: envelope.campaignId });
    } else asked.push(`${method} ${url}`);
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

  it.each([
    ['a conflict, and it was opened again', true, 'conflict'],
    ['a conflict, and it was never left', false, 'conflict'],
    ['an error, and it was opened again', true, 'error'],
  ])(
    'keeps what another device saved when the save ends in %s',
    async (_what, leave, answer) => {
      const { a, b, w } = await twoCampaigns();
      await w.campaign.getState().updateCampaign({
        coopSession: createHostCoopSession('match-1', 'ROOM01'),
      });
      const save = hold(a, 'PUT');
      const change = w.campaign
        .getState()
        .updateCampaign({ name: 'A changed' });
      await save.reached;
      const conflict = conflictWith(a, 'From another device');
      if (leave) {
        await w.open(b);
        await w.open(a);
      }
      await save.release(answer === 'conflict' ? conflict : reply(503, {}));
      await change;

      expect(openName(w)).toBe('From another device');
      await w.campaign.getState().updateCampaign({ description: 'and on' });
      expect(row(a).body).toMatchObject({
        name: 'From another device',
        description: 'and on',
      });
    },
  );

  it('leaves the conflict of the open campaign for the player', async () => {
    const { a, b, w } = await twoCampaigns();
    await w.open(b);
    server.down = true;
    w.rename('B changed');
    await w.save();
    server.down = false;
    conflictWith(b, 'B from another device');
    await w.open(a);
    await w.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('match-1', 'ROOM01'),
    });

    const save = hold(a, 'PUT');
    const left = w.session.leaveEndedCoopSession(
      w.campaign.getState().campaign!.coopSession!.matchId!,
    );
    await save.reached;
    await w.open(b);
    expect(page(w).saveState).toBe('conflict');
    await save.release(conflictWith(a, 'A from another device'));
    await left;

    expect(page(w).saveState).toBe('conflict');
    expect(openName(w)).toBe('B changed');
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
  it('ignores the save of a campaign that was closed', async () => {
    const { a, w } = await twoCampaigns();
    w.rename('A changed');
    const save = hold(a, 'PUT');
    void w.save();
    await save.reached;
    w.session.clearLiveCampaign();
    const before = known(w);
    await save.release();
    expect(known(w)).toEqual(before);
    expect(page(w)).toMatchObject({ campaignId: null, saveState: 'idle' });
  });

  it('sends no save of the open one for the read after a hidden page', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    page(w).flushPendingMutations();
    await settle();
    const read = hold(a, 'GET');
    page(w).reconcileAfterDiscardFlush();
    await read.reached;
    await w.open(b);
    puts = [];
    await read.release();
    await pass(5000);
    expect(puts).toEqual([]);
  });

  it('saves the open one though the page was hidden in the one before', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    page(w).flushPendingMutations();
    await settle();
    await w.open(b);
    w.rename('B changed');
    asked = [];
    page(w).reconcileAfterDiscardFlush();
    await pass(2000);
    expect(asked.filter((one) => one.includes(a))).toEqual([]);
    expect(row(b).body.name).toBe('B changed');
  });

  it('sends the edits of the open one when it closes after the one before', async () => {
    const { b, w } = await twoCampaigns();
    await w.open(b);
    server.down = true;
    w.rename('B changed');
    await w.save();
    server.down = false;
    const a = [...rows.keys()].find((id) => id !== b)!;
    await w.open(a);
    w.rename('A changed');
    page(w).flushPendingMutations();
    await settle();
    await w.open(b);
    page(w).flushPendingMutations();
    await settle();
    expect(row(b).body.name).toBe('B changed');
  });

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

describe('opening another campaign', () => {
  /** B is changed and saved nowhere but in this browser; A is open. */
  async function unsavedB() {
    const { a, b, w } = await twoCampaigns();
    await w.open(b);
    server.down = true;
    w.rename('B changed');
    await w.save();
    server.down = false;
    await w.open(a);
    return { a, b, w };
  }
  const garble = (id: string) => {
    const { body } = row(id);
    rows.set(id, {
      ...row(id),
      body: { ...body, currentDate: 'garbage' },
    } as SerializedCampaign);
  };

  it.each([
    ['', twoCampaigns],
    [' and has unsaved changes', unsavedB],
  ])(
    'keeps the open one when the record cannot be read%s',
    async (_what, prepare) => {
      const { a, b, w } = await prepare();
      const good = row(b);
      garble(b);
      await w.open(b);
      expect(page(w)).toMatchObject({ campaignId: a, saveState: 'error' });
      expect(openName(w)).toBe('A');

      w.rename('A changed');
      await pass(2000);
      expect(page(w).saveState).toBe('saved');
      expect(row(a).body.name).toBe('A changed');

      rows.set(b, good);
      await w.open(b);
      expect(openName(w)).toBe(prepare === unsavedB ? 'B changed' : 'B');
    },
  );

  it('keeps the open one, and the copy, when the storage has no room', async () => {
    const { a, b, w } = await unsavedB();
    const write = Storage.prototype.setItem;
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === 'campaign-store' && value.includes('B changed'))
          throw new DOMException('full', 'QuotaExceededError');
        write.call(this, key, value);
      });
    await w.open(b);
    expect(page(w)).toMatchObject({ campaignId: a, saveState: 'error' });
    expect(openName(w)).toBe('A');
    full.mockRestore();
    await w.open(b);
    expect(openName(w)).toBe('B changed');
  });

  it('takes nothing over that was known of the one before', async () => {
    const { a, b } = await unsavedB();
    rows.delete(a);
    const w = openWindow();
    await w.open(a);
    expect(page(w).legacyUnadopted).toBe(true);
    page(w).reportLaunchConflict({} as never);

    await w.open(b);
    expect(page(w)).toMatchObject({
      legacyUnadopted: false,
      launchConflict: null,
    });
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
  });

  /** B has a unit, so opening it goes on to read that unit's limits. */
  async function limitsHeld() {
    const { a, b, w } = await twoCampaigns();
    await w.open(b);
    w.roster.getState().addUnit({
      unitId: 'unit-1',
      unitRef: 'locust-lct-1v',
      unitSource: 'canonical',
      unitName: 'Scout',
      chassisVariant: 'Locust LCT-1V',
      readiness: 'Ready',
    });
    await w.save();
    await w.open(a);
    const limits = hold('assigned-design', 'GET');
    const opened = page(w).loadCampaign(b);
    await limits.reached;
    return { a, b, w, limits, opened };
  }

  it('keeps an edit made at once through a reload', async () => {
    const { b, w } = await limitsHeld();
    w.rename('B changed');

    const reloaded = openWindow();
    await reloaded.open(b);
    expect(openName(reloaded)).toBe('B changed');
    expect(page(reloaded).saveState).not.toBe('saved');
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
  });

  it('finishes though a third one was asked for and did not open', async () => {
    const { b, w, limits, opened } = await limitsHeld();
    await w.open('no-such-campaign');
    await limits.release();
    await expect(opened).resolves.toBe(true);
    w.rename('B changed');
    await pass(2000);
    expect(row(b).body.name).toBe('B changed');
  });

  it('does not say it is open when it was left again', async () => {
    const { a, w, limits, opened } = await limitsHeld();
    await w.open(a);
    await limits.release();
    await expect(opened).resolves.toBe(false);
  });

  it('shows a change stored meanwhile at once, not the record read before', async () => {
    const { a, w, save } = await leftWhileSaving();
    const read = hold(a, 'GET', true);
    const opened = w.open(a);
    await read.reached;
    await save.release();
    const again = hold(a, 'GET');
    await read.release();
    await opened;
    expect(openName(w)).toBe('A changed');
    await again.release();
    await pass(2000);
    expect(page(w)).toMatchObject({ campaignId: a, saveState: 'saved' });
    expect(row(a).body.name).toBe('A changed');
  });
});

describe('the first save of a page that has only the stored copy', () => {
  async function storedCopyChanged() {
    const { a, b } = await twoCampaigns();
    const w = openWindow();
    expect(page(w).baseVersion).toBe(0);
    w.rename('A changed');
    const read = hold(a, 'GET');
    const saved = w.save();
    await read.reached;
    return { a, b, w, read, saved };
  }
  async function expectAKept(w: Window, a: string, b: string) {
    await pass(5000);
    expect(puts.every(({ to, holds: held }) => to === held)).toBe(true);
    expect(row(b).version).toBe(1);
    await w.open(a);
    await pass(2000);
    expect(openName(w)).toBe('A changed');
    expect(page(w)).toMatchObject({ campaignId: a, saveState: 'saved' });
    expect(row(a).body.name).toBe('A changed');
  }

  it('sends nothing when another campaign was opened during its read', async () => {
    const { a, b, w, read, saved } = await storedCopyChanged();
    await w.open(b);
    await read.release();
    await expect(saved).resolves.toMatchObject({ status: 'error' });
    expect(puts).toEqual([]);
    await expectAKept(w, a, b);
  });

  it('sends nothing while another campaign is still being opened', async () => {
    const { a, b, w, read, saved } = await storedCopyChanged();
    w.toast.mockClear();
    const other = hold(b, 'GET');
    const opened = w.open(b);
    await other.reached;
    await read.release();
    await other.release();
    await opened;
    await expect(saved).resolves.toMatchObject({ status: 'error' });
    expect(puts).toEqual([]);
    // Nothing failed: the change waits for its campaign to be opened again.
    expect(w.toast).not.toHaveBeenCalled();
    await expectAKept(w, a, b);
  });

  it('is tried again when that other campaign does not open', async () => {
    const { a, w, read } = await storedCopyChanged();
    const other = hold('no-such-campaign', 'GET');
    const opened = w.open('no-such-campaign');
    await other.reached;
    await read.release();
    await other.release();
    await opened;
    await pass(2000);
    expect(page(w)).toMatchObject({ campaignId: a, saveState: 'saved' });
    expect(row(a).body.name).toBe('A changed');
  });
});

describe('something done in a campaign that is left before it is saved', () => {
  const hasOrder = (id: string) =>
    JSON.stringify(row(id).body).includes('Medium Laser');

  it.each([true, false])(
    'puts an order in its own (left: %s)',
    async (left) => {
      const { a, b, w } = await twoCampaigns();
      w.rename('A changed');
      const save = hold(a, 'PUT');
      const order = w.trade.saveTrade(() =>
        w.command.addAcquisitionRequest({
          partName: 'Medium Laser',
          quantity: 1,
          availability: AvailabilityRating.C,
          isConsumable: false,
        }),
      );
      await save.reached;
      if (left) await w.open(b);
      await save.release();
      await expect(order).resolves.toMatchObject({ applied: !left });
      expect(w.toast.mock.calls.map(([{ message }]) => message)).toEqual(
        left ? [expect.stringContaining('was not carried out')] : [],
      );
      await pass(3000);
      expect(hasOrder(a)).toBe(!left);
      expect(hasOrder(b)).toBe(false);
    },
  );

  it.each(['the sign-in', 'the save', 'the new session'])(
    'hosts no other campaign when it was left during %s',
    async (when) => {
      const { a, b, w } = await twoCampaigns();
      let go!: () => void;
      const held = new Promise<void>((resolve) => (go = resolve));
      jest.mocked(mintCoopCredential).mockImplementation(async () => {
        if (when === 'the sign-in') await held;
        return {
          wireToken: 'token',
          displayName: 'Host',
          token: { playerId: 'host' },
        } as never;
      });
      jest.mocked(createCoopCampaignMatch).mockImplementation(async () => {
        if (when === 'the new session') await held;
        return { matchId: 'match-1', roomCode: 'ROOM01' } as never;
      });
      const save = when === 'the save' ? hold(a, 'PUT') : null;
      const hosted = w.session
        .hostOpenCampaign('password')
        .then(String, String);
      await settle();
      await w.open(b);
      go();
      await save?.release();

      expect(await hosted).toMatch(/^Error/);
      expect(w.toast).toHaveBeenCalledTimes(1);
      await pass(3000);
      expect(w.campaign.getState().campaign?.coopSession).toBeUndefined();
      expect(row(b)).toMatchObject({ version: 1 });
      expect(row(b).body.coopSession).toBeUndefined();
      expect(asked.filter((one) => one.startsWith('DELETE'))).toHaveLength(
        when === 'the new session' ? 1 : 0,
      );
    },
  );
});

it('tells the other windows of a save that was answered after it was left', async () => {
  Object.assign(globalThis, { BroadcastChannel: FakeChannel });
  try {
    const { a, b, w } = await twoCampaigns();
    channels.clear();
    const [here, other] = [openWindow(), openWindow()];
    await here.open(a);
    await other.open(a);
    here.rename('A changed');
    const save = hold(a, 'PUT');
    void here.save();
    await save.reached;
    await here.open(b);
    await save.release();
    await pass(100);
    expect(openName(other)).toBe('A changed');
    other.rename('A changed again');
    await pass(2000);
    expect(page(other).saveState).toBe('saved');
    expect(row(a).body.name).toBe('A changed again');
    expect(w).toBeDefined();
  } finally {
    channels.clear();
    Reflect.deleteProperty(globalThis, 'BroadcastChannel');
  }
});

describe('a campaign the server does not have', () => {
  /** A new campaign is being saved for the first time when B is opened. */
  async function newAndLeft() {
    const b = await newCampaign('B');
    const w = openWindow();
    await w.open(b);
    const a = w.campaign.getState().createCampaign('New', 'davion') as string;
    w.roster.getState().initRoster(a);
    const save = hold(a, 'PUT');
    void w.save();
    await save.reached;
    await w.open(b);
    return { a, b, w, save };
  }
  const kept = (w: Window) => w.copies.keptCampaigns().map(({ name }) => name);

  it('is kept when its first save fails after another was opened', async () => {
    const { a, w, save } = await newAndLeft();
    await save.release(reply(503, {}));
    await pass(5000);
    expect(kept(w)).toEqual(['New']);

    const reloaded = openWindow();
    await reloaded.open(a);
    expect(openName(reloaded)).toBe('New');
    expect(page(reloaded)).toMatchObject({
      campaignId: a,
      baseVersion: 0,
      legacyUnadopted: true,
    });
  });

  it('is opened as saved when its first save is stored after all', async () => {
    const { a, w, save } = await newAndLeft();
    await save.release();
    await w.open(a);
    expect(openName(w)).toBe('New');
    expect(page(w)).toMatchObject({ saveState: 'saved', baseVersion: 1 });
    expect(kept(w)).toEqual([]);
  });

  it.each([true, false])(
    'is kept when it is adopted late (stored: %s)',
    async (stored) => {
      const { a, b } = await twoCampaigns();
      const old = row(a);
      rows.delete(a);
      const w = openWindow();
      await w.open(a);
      const adopt = hold(`${a}/adopt`, 'POST');
      void page(w).adoptLegacyCampaign();
      await adopt.reached;
      await w.open(b);
      expect(kept(w)).toEqual(['A']);
      await w.open(a);
      expect(openName(w)).toBe('A');
      if (stored) rows.set(a, old);
      await adopt.release(stored ? reply(201, old) : reply(503, {}));
      expect(openName(w)).toBe('A');
      expect(page(w)).toMatchObject({
        campaignId: a,
        legacyUnadopted: !stored,
        baseVersion: stored ? 1 : 0,
      });
    },
  );

  it('is not kept when it is only a view of what its host has', async () => {
    const b = await newCampaign('B');
    const w = openWindow();
    await w.open(b);
    w.campaign.getState().createGuestMirrorCampaign('match-1', {
      campaignId: 'of-the-host',
      campaignName: 'Theirs',
      factionId: 'davion',
      roomCode: 'ROOM01',
    } as never);
    page(w).reset();
    await w.open(b);
    expect(kept(w)).toEqual([]);
  });
});

it.each(['before', 'while'])(
  'keeps a change that waits for a decision when it was refused %s another campaign was opened',
  async (when) => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    const save = hold(a, 'PUT');
    const saved = w.save();
    await save.reached;
    const other = hold(b, 'GET');
    const opened = when === 'while' ? w.open(b) : undefined;
    await save.release(conflictWith(a, 'From elsewhere'));
    await expect(saved).resolves.toMatchObject({ status: 'conflict' });
    const isOpened = opened ?? w.open(b);
    await other.release();
    await isOpened;
    expect(openName(w)).toBe('B');

    const expectToDecide = async (at: Window) => {
      await at.open(a);
      expect(openName(at)).toBe('A changed');
      expect(page(at)).toMatchObject({ campaignId: a, saveState: 'conflict' });
    };
    await expectToDecide(w);
    const reloaded = openWindow();
    await expectToDecide(reloaded);

    await page(reloaded).resolveConflictTakeServer();
    await reloaded.open(b);
    await reloaded.open(a);
    expect(openName(reloaded)).toBe('From elsewhere');
    expect(page(reloaded).saveState).toBe('saved');
  },
);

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

describe('copies of one campaign in two windows', () => {
  it('keeps a different first edit from the window the sender started from', async () => {
    const { a, b, w } = await twoCampaigns();
    const sender = openWindow();
    await sender.open(a);
    sender.rename('A sent');
    const put = hold(a, 'PUT', true);
    const saving = sender.save();
    await put.reached;
    await sender.open(b);
    w.rename('A edited in the first window');
    await w.open(b);
    await put.release();
    await saving;

    const reload = openWindow();
    await reload.open(a);
    expect(openName(reload)).toBe('A edited in the first window');
    expect(page(reload).saveState).toBe('conflict');
  });

  it.each(['name', 'roster'])(
    'keeps a %s change during a conflict when the earlier save answers',
    async (change) => {
      const { a, b, w, save, result } = await leftWhileSaving(true);
      expect(row(a).version).toBe(2);
      conflictWith(a, 'Another player');
      await w.open(a);
      expect(page(w).saveState).toBe('conflict');
      if (change === 'name') w.rename('My later change');
      else
        w.roster.getState().addUnit({
          unitId: 'later',
          unitRef: 'locust-lct-1v',
          unitSource: 'canonical',
          unitName: 'Later addition',
          chassisVariant: 'Locust LCT-1V',
          readiness: 'Ready',
        });
      await w.open(b);
      await save.release();
      await result;
      const reload = openWindow();
      await reload.open(a);
      expect(page(reload).saveState).toBe('conflict');
      if (change === 'name') expect(openName(reload)).toBe('My later change');
      else
        expect(reload.roster.getState().units).toEqual([
          expect.objectContaining({ unitId: 'later' }),
        ]);
    },
  );

  it('keeps saving after an old blocked reply follows a healthy read', async () => {
    const { a, w, save, result } = await leftWhileSaving();
    await w.open(a);
    expect(page(w).dirty).toBe(true);
    await save.release(
      reply(409, {
        kind: 'blocked',
        reason: 'record-damaged',
        error: 'The record is damaged.',
      }),
    );
    await result;
    w.rename('A after the healthy read');
    expect(await w.save()).toMatchObject({ status: 'saved' });
    expect(row(a).body.name).toBe('A after the healthy read');
  });

  it('keeps the later edit when its window leaves first and the older save lands last', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A day 1');
    const save = hold(a, 'PUT');
    const saving = w.save();
    await save.reached;
    const other = openWindow();
    await other.open(a);
    expect(openName(other)).toBe('A day 1');
    other.rename('A day 30');
    await other.open(b);
    await w.open(b);
    await save.release();
    await saving;
    expect(row(a).body.name).toBe('A day 1');

    await other.open(a);
    expect(openName(other)).toBe('A day 30');
    expect(page(other).dirty).toBe(true);
  });

  it.each(['return', 'reload', 'reload with a damaged shared roster'])(
    'keeps the browser campaign’s roster on %s after another window opened B',
    async (how) => {
      const { a, b } = await twoCampaigns();
      rows.delete(a);
      const w = openWindow();
      await w.open(a);
      w.roster.getState().addUnit({
        unitId: 'scout',
        unitRef: 'locust-lct-1v',
        unitSource: 'canonical',
        unitName: 'Scout',
        chassisVariant: 'Locust LCT-1V',
        readiness: 'Ready',
      });
      w.rename('A day 1');
      const other = openWindow();
      await other.open(b);
      expect(other.roster.getState().campaignId).toBe(b);
      w.rename('A day 30');

      if (how === 'reload with a damaged shared roster')
        localStorage.setItem(CAMPAIGN_ROSTER_STORE_NAME, '{');
      const restored = how === 'return' ? other : openWindow();
      await restored.open(a);
      expect(openName(restored)).toBe('A day 30');
      expect(restored.roster.getState()).toMatchObject({
        campaignId: a,
        units: [{ unitId: 'scout' }],
      });
      const adopt = hold(`${a}/adopt`, 'POST');
      const adoption = page(restored).adoptLegacyCampaign();
      await adopt.reached;
      const sent = jest.mocked(fetch).mock.calls.at(-1)![1]!;
      const { envelope } = JSON.parse(String(sent.body));
      await adopt.release(reply(201, { ...envelope, version: 1 }));
      expect(await adoption).toBe(true);
      expect(envelope.body.rosterProjection.units).toEqual([
        expect.objectContaining({ unitId: 'scout' }),
      ]);
    },
  );

  it.each(['only this browser has', 'has unsaved changes'])(
    'brings back the newest one of a campaign that %s',
    async (what) => {
      const { a, b } = await twoCampaigns();
      if (what === 'only this browser has') rows.delete(a);
      const w = openWindow();
      await w.open(a);
      const save = async (name: string) => {
        w.rename(name);
        if (!rows.has(a)) return;
        server.down = true;
        await w.save();
        server.down = false;
      };
      await save('A day 1');
      const other = openWindow();
      await other.open(b);
      await save('A day 30');

      await other.open(a);
      expect(openName(other)).toBe('A day 30');
    },
  );

  it.each(['saves it again', 'opens another one'])(
    'keeps a refused change when the other window %s before this one leaves',
    async (what) => {
      const { a, b, w } = await twoCampaigns();
      const other = openWindow();
      await other.open(a);
      other.rename('A by the other');
      await other.save();
      w.rename('A by this one');
      await w.save();
      expect(page(w).saveState).toBe('conflict');
      if (what === 'saves it again') {
        other.rename('A by the other again');
        await other.save();
      } else await other.open(b);

      await w.open(b);
      await w.open(a);
      expect(openName(w)).toBe('A by this one');
      expect(page(w).saveState).toBe('conflict');
    },
  );

  it('does not bring back a change that was given up two reloads later', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    const save = hold(a, 'PUT');
    const saved = w.save();
    await save.reached;
    await save.release(conflictWith(a, 'From elsewhere'));
    await saved;
    await openWindow().open(b);
    w.rename('A changed more');
    const reloaded = openWindow();
    await reloaded.open(a);
    reloaded.rename('A changed most');
    const again = openWindow();
    await again.open(a);
    expect(page(again).saveState).toBe('conflict');
    await page(again).resolveConflictTakeServer();

    await again.open(b);
    await again.open(a);
    expect(openName(again)).toBe('From elsewhere');
    expect(page(again).saveState).toBe('saved');
  });
});

describe('a campaign that was left while the server took it over', () => {
  const aside = (id: string) => localStorage.getItem(`unsaved-campaign-${id}`);

  /** A, which only this browser has, is adopted or saved for the first time. */
  async function takenOver(how: 'adoption' | 'first save') {
    const { a, b } = await twoCampaigns();
    const old = row(a);
    if (how === 'first save') {
      const w = openWindow();
      await w.open(b);
      const id = w.campaign.getState().createCampaign('A', 'davion') as string;
      w.roster.getState().initRoster(id);
      const save = hold(id, 'PUT');
      void w.save();
      await save.reached;
      return { a: id, b, w, answer: () => save.release() };
    }
    rows.delete(a);
    const w = openWindow();
    await w.open(a);
    const adopt = hold(`${a}/adopt`, 'POST');
    void page(w).adoptLegacyCampaign();
    await adopt.reached;
    const answer = async () => {
      rows.set(a, old);
      await adopt.release(reply(201, old));
    };
    return { a, b, w, answer };
  }

  it.each(['reload', 'wait for autosave'])(
    'keeps an edit made before an adoption answer on the same visit (%s)',
    async (how) => {
      const { a, w, answer } = await takenOver('adoption');
      w.rename('After adoption started');
      await pass(3000);
      expect(puts).toEqual([]);
      await answer();
      expect(page(w)).toMatchObject({ dirty: true, legacyUnadopted: false });
      expect(w.campaign.getState().pendingWrite).toMatchObject({
        campaignId: a,
        baseVersion: 1,
      });
      const current = how === 'reload' ? openWindow() : w;
      if (how === 'reload') {
        jest.clearAllTimers();
        await current.open(a);
      }
      expect(openName(current)).toBe('After adoption started');
      await pass(3000);
      expect(row(a)).toMatchObject({
        version: 2,
        body: { name: 'After adoption started' },
      });
      expect(page(current)).toMatchObject({ dirty: false, saveState: 'saved' });
    },
  );

  it.each(['adoption', 'first save'] as const)(
    'leaves no copy of it behind after the %s',
    async (how) => {
      const { a, b, w, answer } = await takenOver(how);
      await w.open(b);
      expect(aside(a)).not.toBeNull();
      await answer();
      await pass(2000);
      expect(aside(a)).toBeNull();
    },
  );

  it.each([
    ['adoption', false],
    ['adoption', true],
    ['first save', false],
    ['first save', true],
  ] as const)(
    'saves a change made during the %s (opened again before the answer: %s)',
    async (how, before) => {
      const { a, b, w, answer } = await takenOver(how);
      w.rename('A changed');
      await w.open(b);
      if (before) await w.open(a);
      await answer();
      if (!before) await w.open(a);
      expect(openName(w)).toBe('A changed');
      await pass(3000);
      expect(page(w)).toMatchObject({ campaignId: a, saveState: 'saved' });
      expect(row(a).body.name).toBe('A changed');
      expect(aside(a)).toBeNull();
    },
  );
});

it('installs no record read before another campaign was opened in between', async () => {
  const { a, b, w } = await twoCampaigns();
  await w.open(b);
  const slow = hold(a, 'GET', true);
  void w.open(a);
  await slow.reached;
  await w.open(b);
  await w.open(a);
  w.rename('A changed');
  await w.save();
  await slow.release();
  expect(page(w)).toMatchObject({ campaignId: a, baseVersion: 2 });
  w.rename('A changed again');
  await pass(3000);
  expect(page(w).saveState).toBe('saved');
  expect(row(a).body.name).toBe('A changed again');
});
