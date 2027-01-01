/**
 * What only the browser has of a co-op host's campaign, once its page is gone
 * or opens another campaign. The host saves it: no page does that alone, and a
 * copy that owes nothing leaves no trace. A newer row of the server stands, and
 * takes back only the battle results it lacks, for the host to save.
 */
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { hostEditsAfter, isUnsaved } from '../storedCampaignCopy';
import {
  conflictWith,
  failures,
  hold,
  installDelayedServer,
  openName,
  page,
  puts,
  row,
  type Window,
} from './campaignLateAnswers.test-helpers';
import {
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from './campaignWindows.test-helpers';
import { emptyCombatOutcome } from './emptyCombatOutcome.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

installDelayedServer();

const session = createHostCoopSession('ABC234', 'match-1');
const result = emptyCombatOutcome('battle');

const aside = (id: string) => localStorage.getItem(`unsaved-campaign-${id}`);
const results = (w: Window) =>
  w.campaign.getState().pendingBattleOutcomes.map(({ matchId }) => matchId);
const sentResults = (id: string) => row(id).body.pendingBattleOutcomes ?? [];
const create = (w: Window) =>
  w.campaign.getState().createCampaign('Second', 'davion', {});
/** What the next page would read of the open campaign. */
const stored = () => ({
  copy: JSON.parse(localStorage.getItem('campaign-store')!).state,
  writer: JSON.parse(localStorage.getItem('open-campaign-writer')!),
});

/** B, and a host's campaign whose page has it saved. */
async function hosting() {
  const b = await newCampaign('B');
  localStorage.clear();
  const host = openWindow();
  const id = host.campaign
    .getState()
    .createCampaign('Host', 'davion', {}, { coopSession: session });
  host.roster.getState().initRoster(id);
  expect((await host.save()).status).toBe('saved');
  puts.length = 0;
  return { b, id, host };
}

/** Its page closes with a battle result that was never sent. */
async function leftUnsent() {
  const all = await hosting();
  all.host.campaign.getState().enqueueOutcome(result);
  all.host.close();
  expect(puts).toEqual([]);
  return all;
}

async function expectKeptForTheHost(id: string) {
  const { version } = row(id);
  const w = openWindow();
  await w.open(id);
  expect(results(w)).toEqual(['battle']);
  expect(w.campaign.getState().campaign?.coopSession).toEqual(session);
  expect(page(w)).toMatchObject({ dirty: true, saveState: 'idle' });
  await jest.advanceTimersByTimeAsync(10_000);
  expect(row(id).version).toBe(version);
  expect(sentResults(id)).toEqual([]);
  expect((await w.save()).status).toBe('saved');
  expect(sentResults(id)).toHaveLength(1);
  w.close();
}

describe('the mark of a host copy', () => {
  const host = { id: 'a', rootForceId: 'f', coopSession: session };
  const guest = { ...host, coopSession: { ...session, mode: 'guest' } };
  const solo = { ...host, coopSession: undefined };
  const other = { ...host, id: 'b' };

  it.each([
    // The save state, the open campaign, the mark before and after.
    ['an edit marks it', true, 'a', host, null, 'a'],
    ['an edit before the first read marks it', true, null, host, null, 'a'],
    ['a failed save whose edit stands keeps it', true, 'a', host, 'a', 'a'],
    ['a save or a rollback clears it', false, 'a', host, 'a', null],
    ['a page that has read nothing leaves it', false, null, host, 'a', 'a'],
    ['a page that starts another one leaves it', false, 'b', host, 'a', 'a'],
    ['an answer for the one before leaves it', true, 'a', other, 'a', 'a'],
    ['the end of the session clears it', true, 'a', solo, 'a', null],
    ['a guest never has one', true, 'a', guest, null, null],
    ['nothing open leaves it', false, null, null, 'a', 'a'],
  ])('%s', (_event, dirty, campaignId, open, before, after) => {
    expect(hostEditsAfter({ dirty, campaignId }, open, before)).toBe(after);
  });

  it('counts only for the campaign it names, and for its host', () => {
    const key = { instanceId: 'host-a', revision: 1 };
    const unsaved = (campaign: typeof host | typeof guest) =>
      isUnsaved({ campaign, cachedCampaignKey: key, hostEdits: 'a' });
    expect([host, guest, other].map(unsaved)).toEqual([true, false, false]);
  });
});

describe('an unsent result of a host whose page is gone', () => {
  it.each(['creates', 'opens'])(
    'waits for the host when a new page %s another campaign',
    async (what) => {
      const { b, id } = await leftUnsent();
      const w = openWindow();
      if (what === 'creates') create(w);
      else await w.open(b);
      w.close();
      expect(puts.filter(({ to }) => to === id)).toEqual([]);
      await expectKeptForTheHost(id);
    },
  );

  it('waits when a page that was open before writes its own campaign', async () => {
    const { b, id, host } = await hosting();
    const w = openWindow();
    await w.open(b);
    host.campaign.getState().enqueueOutcome(result);
    host.close();
    w.rename('B changed');
    expect((await w.save()).status).toBe('saved');
    w.close();
    await expectKeptForTheHost(id);
  });

  it('waits when a new page writes the copy again before it reads the campaign', async () => {
    const { id } = await leftUnsent();
    const w = openWindow();
    // Any change of the store writes the copy, also one that is no edit.
    w.campaign.setState({ activityLog: [] });
    expect(stored().writer).toMatchObject({ campaignId: id, unsaved: true });
    create(w);
    w.close();
    await expectKeptForTheHost(id);
  });

  it('waits as a browser copy while the server does not find the campaign', async () => {
    const { b, id } = await leftUnsent();
    rows.delete(id);
    for (let visit = 0; visit < 2; visit += 1) {
      const w = openWindow();
      await w.open(id);
      expect(results(w)).toEqual(['battle']);
      expect(page(w).legacyUnadopted).toBe(true);
      await w.open(b);
      w.close();
    }
    expect(rows.has(id)).toBe(false);
  });

  it('stays the only copy when a second one does not fit', async () => {
    const { b, id } = await leftUnsent();
    const setItem = Storage.prototype.setItem;
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key.startsWith('unsaved-campaign-'))
          throw new DOMException('full', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
    const before = { ...localStorage };
    const w = openWindow();
    expect(() => create(w)).toThrow(/^Host has unsaved.*save it first/);
    await w.open(b);
    expect(page(w).errorMessage).toMatch(/^Host has unsaved.*save it first/);
    expect({ ...localStorage }).toEqual(before);
    w.close();
    await expectKeptForTheHost(id);
    const next = openWindow();
    create(next);
    next.close();
    full.mockRestore();
    expect(sentResults(id)).toHaveLength(1);
  });
});

describe('a host copy that owes nothing', () => {
  /** No page keeps it, and the next one asks for nothing. */
  async function expectSettled(b: string, id: string, waiting: string[]) {
    expect(stored().writer).toMatchObject({ campaignId: id, unsaved: false });
    const w = openWindow();
    await w.open(b);
    w.close();
    expect(aside(id)).toBeNull();
    const next = openWindow();
    await next.open(id);
    expect(results(next)).toEqual(waiting);
    expect(page(next)).toMatchObject({ dirty: false, saveState: 'saved' });
    next.close();
  }

  it('is settled by a completed save', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    expect(stored().writer.unsaved).toBe(true);
    expect((await host.save()).status).toBe('saved');
    host.close();
    await expectSettled(b, id, ['battle']);
  });

  it('is settled by a save after the page was opened again', async () => {
    const { b, id } = await leftUnsent();
    const w = openWindow();
    await w.open(id);
    expect((await w.save()).status).toBe('saved');
    w.close();
    await expectSettled(b, id, ['battle']);
  });

  it('is settled by a refused change that was taken back', async () => {
    const { b, id, host } = await hosting();
    server.down = true;
    await host.campaign.getState().updateCampaign({ name: 'Refused' });
    server.down = false;
    expect(host.campaign.getState().campaign?.name).toBe('Host');
    host.close();
    await expectSettled(b, id, []);
  });

  it('is settled also when the saved copy does not fit any more', async () => {
    const { id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const setItem = Storage.prototype.setItem;
    jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key === 'campaign-store' && value.includes('"revision":2'))
          throw new DOMException('full', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
    expect((await host.save()).status).toBe('saved');
    host.close();
    expect(stored()).toMatchObject({
      copy: { cachedCampaignKey: { revision: 1 } },
      writer: { campaignId: id, unsaved: false },
    });
    const next = openWindow();
    create(next);
    next.close();
    expect(aside(id)).toBeNull();
    expect(sentResults(id)).toHaveLength(1);
  });
});

/** Another writer has the row now, with `changes` of its own. */
function moveRow(id: string, changes: object = {}) {
  const { version, body, ...rest } = row(id);
  const moved = { ...body, name: 'By the room', ...changes };
  rows.set(id, { ...rest, version: version + 1, body: moved });
}
const toasts = (w: Window) =>
  w.toast.mock.calls.map(([{ message }]) => message);
const applied = (w: Window) =>
  w.campaign.getState().campaign?.processedBattleIds ?? [];

/** The room's row is open, and only the result waits for the host to save it. */
async function expectOfferedOnTheRow(w: Window, id: string) {
  const { version } = row(id);
  expect(openName(w)).toBe('By the room');
  expect(results(w)).toEqual(['battle']);
  expect(applied(w)).toEqual([]);
  expect(page(w)).toMatchObject({ dirty: true, baseVersion: version });
  await jest.advanceTimersByTimeAsync(10_000);
  expect(row(id).version).toBe(version);
  expect((await w.save()).status).toBe('saved');
  expect(row(id).body.name).toBe('By the room');
  expect(sentResults(id)).toHaveLength(1);
}

describe('an unsent result when the host opens another campaign in the same page', () => {
  it('waits when the page opens it', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    await host.open(b);
    host.close();
    expect(puts.filter(({ to }) => to === id)).toEqual([]);
    await expectKeptForTheHost(id);
    expect(aside(id)).toBeNull();
  });

  it('stays open when the page would create one', async () => {
    const { host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    expect(() => create(host)).toThrow(/still saving/);
    expect(openName(host)).toBe('Host');
    expect(results(host)).toEqual(['battle']);
    host.close();
  });

  it('waits also after the campaign was opened again in between', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    await host.open(id);
    expect(page(host).dirty).toBe(true);
    await host.open(b);
    host.close();
    await expectKeptForTheHost(id);
  });

  it('keeps the campaign open when the copy does not fit', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const setItem = Storage.prototype.setItem;
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (key.startsWith('unsaved-campaign-'))
          throw new DOMException('full', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
    await host.open(b);
    expect(page(host).errorMessage).toMatch(/^Host has unsaved.*save it first/);
    expect(openName(host)).toBe('Host');
    expect((await host.save()).status).toBe('saved');
    expect(sentResults(id)).toHaveLength(1);
    await host.open(b);
    expect(openName(host)).toBe('B');
    host.close();
    full.mockRestore();
  });

  /** The page leaves while its save of the result is on its way. */
  async function leftDuringSave() {
    const all = await hosting();
    all.host.campaign.getState().enqueueOutcome(result);
    const save = hold(all.id, 'PUT');
    const saving = all.host.save();
    await save.reached;
    await all.host.open(all.b);
    expect(aside(all.id)).not.toBeNull();
    all.host.toast.mockClear();
    return { ...all, save, saving };
  }

  it('is settled by the save that arrives late', async () => {
    const { b, id, host, save, saving } = await leftDuringSave();
    await save.release();
    expect((await saving).status).toBe('saved');
    expect(aside(id)).toBeNull();
    await host.open(id);
    expect(results(host)).toEqual(['battle']);
    expect(page(host)).toMatchObject({ dirty: false, saveState: 'saved' });
    await host.open(b);
    expect(aside(id)).toBeNull();
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('is settled by the save that arrives after it was opened again', async () => {
    const { b, id, host, save, saving } = await leftDuringSave();
    await host.open(id);
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    await save.release();
    await saving;
    expect(results(host)).toEqual(['battle']);
    expect(page(host)).toMatchObject({
      dirty: false,
      baseVersion: row(id).version,
    });
    await host.open(b);
    expect(aside(id)).toBeNull();
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  /** A save of edition 2 came back after the host reopened edition 1. */
  async function awaitingSavedCopy() {
    const { id, host, save, saving } = await leftDuringSave();
    await host.open(id);
    const read = hold(id, 'GET');
    await save.release();
    expect((await saving).status).toBe('saved');
    await read.reached;
    expect(row(id).version).toBe(2);
    return { id, host, read };
  }

  async function expectNoAutomaticWrite(
    read: ReturnType<typeof hold>,
    failure?: Error,
  ) {
    const sent = puts.length;
    await read.release(failure);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(puts).toHaveLength(sent);
  }

  it('keeps a confirmed host copy for review if reading it back failed', async () => {
    const { id, host, read } = await awaitingSavedCopy();
    await expectNoAutomaticWrite(read, new TypeError('Failed to fetch'));
    expect(row(id).version).toBe(2);
    expect(results(host)).toEqual(['battle']);
    host.close();
  });

  it('installs the whole newer row when another writer was faster than the read after a late save', async () => {
    const { id, host, read } = await awaitingSavedCopy();
    moveRow(id, {
      rosterProjection: { ...row(id).body.rosterProjection, missionCount: 7 },
    });
    await read.release();
    expect(openName(host)).toBe('By the room');
    expect(host.roster.getState().missionCount).toBe(7);
    expect(host.campaign.getState().cachedCampaignKey).toMatchObject({
      revision: 3,
    });
    expect(page(host)).toMatchObject({
      dirty: false,
      baseVersion: 3,
      saveState: 'saved',
    });
    expect(results(host)).toEqual(['battle']);
    expect(toasts(host)).toEqual([]);
    expect((await host.save()).status).toBe('saved');
    expect(row(id).body.rosterProjection?.missionCount).toBe(7);
    expect(sentResults(id)).toHaveLength(1);
    host.close();
  });

  it('says nothing of a saved roster change when another writer was faster than that read', async () => {
    const { b, id, host } = await hosting();
    host.roster.setState({ missionCount: 3 });
    page(host).markDirty();
    const save = hold(id, 'PUT');
    const saving = host.save();
    await save.reached;
    await host.open(b);
    await host.open(id);
    expect(page(host).dirty).toBe(true);
    host.toast.mockClear();
    const read = hold(id, 'GET');
    await save.release();
    expect((await saving).status).toBe('saved');
    await read.reached;
    expect(row(id).body.rosterProjection?.missionCount).toBe(3);
    moveRow(id, {
      rosterProjection: { ...row(id).body.rosterProjection, missionCount: 7 },
    });
    await read.release();
    expect(host.roster.getState().missionCount).toBe(7);
    expect(page(host)).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('keeps an edit made while reading back a late save', async () => {
    const { id, host, read } = await awaitingSavedCopy();
    host.campaign.setState((state) => ({
      campaign: { ...state.campaign!, description: 'After the answer' },
    }));
    moveRow(id);
    await expectNoAutomaticWrite(read);
    expect(host.campaign.getState().campaign?.description).toBe(
      'After the answer',
    );
    expect(openName(host)).toBe('Host');
    expect(page(host).dirty).toBe(true);
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('ignores an older copy read back after a late save', async () => {
    const { id, host, read } = await awaitingSavedCopy();
    rows.set(id, {
      ...row(id),
      version: 1,
      body: { ...row(id).body, name: 'Earlier' },
    });
    await read.release();
    expect(openName(host)).toBe('Host');
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it.each([
    ['another server', { instanceId: 'host-b' }],
    ['another force', { body: { rootForceId: 'not-ours' } }],
  ] as const)(
    'ignores a later copy read back from %s',
    async (_source, change) => {
      const { id, host, read } = await awaitingSavedCopy();
      const saved = row(id);
      rows.set(id, {
        ...saved,
        ...change,
        version: saved.version + 1,
        body: {
          ...saved.body,
          ...('body' in change ? change.body : {}),
          name: 'Unrelated',
        },
      });
      await expectNoAutomaticWrite(read);
      expect(openName(host)).toBe('Host');
      expect(results(host)).toEqual(['battle']);
      expect(page(host).baseVersion).toBeLessThan(3);
      expect(toasts(host)).toEqual([]);
      host.close();
    },
  );

  it('saves an edit made after opening the sent copy again', async () => {
    const { id, host, save, saving } = await leftDuringSave();
    await host.open(id);
    host.campaign.setState((state) => ({
      campaign: { ...state.campaign!, description: 'Later' },
    }));
    await save.release();
    await saving;
    expect(host.campaign.getState().campaign?.description).toBe('Later');
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    expect((await host.save()).status).toBe('saved');
    expect(row(id).body.description).toBe('Later');
    expect(row(id).version).toBe(3);
    expect(sentResults(id)).toHaveLength(1);
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('saves the roster edited while a late answer was being read back', async () => {
    const { id, host, read } = await awaitingSavedCopy();
    host.roster.setState({ missionCount: 4 });
    await expectNoAutomaticWrite(read);
    expect(row(id).version).toBe(2);
    expect(host.roster.getState().missionCount).toBe(4);
    expect(page(host).dirty).toBe(true);
    expect((await host.save()).status).toBe('saved');
    expect(row(id).body.rosterProjection?.missionCount).toBe(4);
    expect(row(id).version).toBe(3);
    expect(sentResults(id)).toHaveLength(1);
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('keeps a later edit when Save is already queued behind the first answer', async () => {
    const { id, host, save, saving } = await leftDuringSave();
    await host.open(id);
    host.campaign.setState((state) => ({
      campaign: { ...state.campaign!, name: 'Next order' },
    }));
    const queued = host.save();
    await save.release();
    expect((await saving).status).toBe('saved');
    expect((await queued).status).toBe('saved');
    expect(row(id).body.name).toBe('Next order');
    expect(row(id).version).toBe(3);
    expect(sentResults(id)).toHaveLength(1);
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('cannot claim the new revision from a different copy in another window', async () => {
    const { id, host, save, saving } = await leftDuringSave();
    const other = openWindow();
    await other.open(id);
    other.campaign.setState((state) => ({
      campaign: { ...state.campaign!, name: 'Different copy' },
    }));
    await host.open(id);
    expect(openName(host)).toBe('Different copy');
    await save.release();
    expect((await saving).status).toBe('saved');
    expect(page(host)).toMatchObject({ dirty: true, baseVersion: 1 });
    expect(host.campaign.getState().cachedCampaignKey?.revision).toBe(1);
    expect(row(id).body.name).toBe('Host');
    expect(sentResults(id)).toHaveLength(1);
    other.close();
    host.close();
  });

  it.each(failures)('waits after %s, and says so', async (_what, answer) => {
    const { id, host, save, saving } = await leftDuringSave();
    await save.release(answer(id));
    await saving;
    expect(openName(host)).toBe('B');
    expect(toasts(host)).toEqual([
      expect.stringMatching(/save failed.*kept in this browser.*Open/),
    ]);
    host.close();
    await expectKeptForTheHost(id);
  });

  it('stays with the open campaign when the save fails after it was opened again', async () => {
    const { id, host, save, saving } = await leftDuringSave();
    await host.open(id);
    await save.release(new TypeError('Failed to fetch'));
    await saving;
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    expect(toasts(host)).toEqual([
      expect.stringMatching(/save failed.*Your changes are not saved/),
    ]);
    expect((await host.save()).status).toBe('saved');
    expect(sentResults(id)).toHaveLength(1);
    host.close();
  });

  it('waits on the row of another writer that refused the late save', async () => {
    const { id, host, save, saving } = await leftDuringSave();
    await save.release(conflictWith(id, 'By the room'));
    await saving;
    await host.open(id);
    await expectOfferedOnTheRow(host, id);
    host.close();
  });

  it('is what was there before a day whose save fails late', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const before = host.campaign.getState().campaign!.currentDate;
    const save = hold(id, 'PUT');
    const day = host.campaign.getState().advanceDay();
    await save.reached;
    await host.open(b);
    await save.release(new TypeError('Failed to fetch'));
    await day;
    await host.open(id);
    expect(host.campaign.getState().campaign?.currentDate).toEqual(before);
    expect(results(host)).toEqual(['battle']);
    expect(applied(host)).toEqual([]);
    expect(page(host).dirty).toBe(true);
    host.close();
  });

  it('is saved before the day, of which a late failure leaves nothing', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const before = host.campaign.getState().campaign!.currentDate;
    const first = hold(id, 'PUT');
    const day = host.campaign.getState().advanceDay();
    await first.reached;
    const save = hold(id, 'PUT');
    await first.release();
    await save.reached;
    expect(applied(host)).toEqual(['battle']);
    await host.open(b);
    expect(aside(id)).toBeNull();
    await save.release(new TypeError('Failed to fetch'));
    await day;
    host.toast.mockClear();
    await host.open(id);
    expect(host.campaign.getState().campaign?.currentDate).toEqual(before);
    expect(results(host)).toEqual(['battle']);
    expect(page(host)).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(toasts(host)).toEqual([]);
    host.close();
  });
});

describe('a campaign that is left while its day is being saved', () => {
  const refused = () =>
    reply(403, {
      kind: 'refused',
      code: 'CAMPAIGN_NOT_CONVERGED',
      reason: 'behind',
      error: 'Not every player has caught up.',
    });
  const answers = [
    ['refused', refused],
    ['lost', () => new TypeError('Failed to fetch')],
    ['stored', () => undefined],
  ] as const;
  const describeAs = (w: Window, description: string) =>
    w.campaign.setState(({ campaign }) => ({
      campaign: { ...campaign!, description },
    }));
  const queue = (w: Window, id: string) =>
    w.campaign.getState().enqueueOutcome(emptyCombatOutcome(id));
  /** What the page shows of the open campaign, and whether it is to save. */
  const shown = (w: Window) => ({
    text: w.campaign.getState().campaign?.description,
    results: results(w),
    dirty: page(w).dirty,
  });
  /** A guest's order moves the row on. */
  const guestSaves = (id: string) => {
    const { version, body, ...rest } = row(id);
    const named = { ...body, name: 'By a guest' };
    rows.set(id, { ...rest, version: version + 1, body: named });
  };
  /** The day of the open campaign `id`, sent and not answered. */
  async function dayOnItsWay(host: Window, id: string) {
    const save = hold(id, 'PUT');
    const day = host.campaign.getState().advanceDay();
    await save.reached;
    host.toast.mockClear();
    return async (answer?: Parameters<typeof save.release>[0]) => {
      await save.release(answer);
      await day;
    };
  }
  /** `hosting`, with another saved campaign of the same host. */
  async function hostingTwo() {
    const all = await hosting();
    const other = all.host.campaign.getState().createCampaign(
      'Other',
      'davion',
      {},
      {
        coopSession: createHostCoopSession('XYZ789', 'match-2'),
      },
    );
    all.host.roster.getState().initRoster(other);
    expect((await all.host.save()).status).toBe('saved');
    await all.host.open(all.id);
    return { ...all, other };
  }

  it.each(answers)(
    'keeps a result and an edit that came after a day that is %s',
    async (how, answer) => {
      const { b, id, host } = await hosting();
      const before = host.campaign.getState().campaign!.currentDate.getTime();
      const answered = await dayOnItsWay(host, id);
      queue(host, 'battle');
      describeAs(host, 'Later');
      await host.open(b);
      await answered(answer());
      host.toast.mockClear();
      await host.open(id);

      const isStored = how === 'stored';
      const date = host.campaign.getState().campaign!.currentDate.getTime();
      expect(date - before).toBe(isStored ? 24 * 60 * 60 * 1000 : 0);
      // The row has moved on, so only the result is taken along, in words.
      expect(shown(host)).toEqual({
        text: isStored ? undefined : 'Later',
        results: ['battle'],
        dirty: true,
      });
      expect(toasts(host)).toEqual(
        isStored ? [expect.stringMatching(/make any other changes again/)] : [],
      );
      expect((await host.save()).status).toBe('saved');
      expect(sentResults(id)).toHaveLength(1);
      expect(aside(id)).toBeNull();
      host.close();
    },
  );

  it('puts nothing aside of a day that nothing came after', async () => {
    const { b, id, host } = await hosting();
    const answered = await dayOnItsWay(host, id);
    await host.open(b);
    expect(aside(id)).toBeNull();
    await answered(refused());
    host.close();
  });

  it('keeps a result that came while the changes from before it were saved', async () => {
    const { b, id, host } = await hosting();
    queue(host, 'battle');
    const answered = await dayOnItsWay(host, id);
    queue(host, 'second');
    await host.open(b);
    await answered(new TypeError('Failed to fetch'));
    await host.open(id);
    expect(results(host)).toEqual(['battle', 'second']);
    expect(page(host).dirty).toBe(true);
    host.close();
  });

  it.each([false, true])(
    'keeps what is changed in another campaign meanwhile (its row moved: %s)',
    async (isMoved) => {
      const { id, other, host } = await hostingTwo();
      const answered = await dayOnItsWay(host, id);
      await host.open(other);
      queue(host, 'battle');
      describeAs(host, 'Other');
      await host.open(id);
      expect(aside(other)).not.toBeNull();
      if (isMoved) {
        const { version, body, ...rest } = row(other);
        rows.set(other, { ...rest, version: version + 1, body });
      }
      host.toast.mockClear();
      await host.open(other);
      const kept = {
        text: isMoved ? undefined : 'Other',
        results: ['battle'],
        dirty: true,
      };
      expect(shown(host)).toEqual(kept);
      expect(toasts(host)).toEqual(
        isMoved ? [expect.stringMatching(/waits for review/)] : [],
      );
      await answered();
      expect(shown(host)).toEqual(kept);
      host.close();
    },
  );

  it.each(answers)(
    'keeps what is changed in its next visit when the day is %s',
    async (how, answer) => {
      const { b, id, host } = await hosting();
      const answered = await dayOnItsWay(host, id);
      await host.open(b);
      await host.open(id);
      queue(host, 'battle');
      describeAs(host, 'Second visit');
      await host.open(b);
      await answered(answer());
      await host.open(id);
      expect(shown(host)).toEqual({
        text: how === 'stored' ? undefined : 'Second visit',
        results: ['battle'],
        dirty: true,
      });
      host.close();
    },
  );

  it.each([false, true])(
    'keeps a result when the row is read again under the day (edited: %s)',
    async (isEdited) => {
      const { id, host } = await hosting();
      const answered = await dayOnItsWay(host, id);
      queue(host, 'battle');
      if (isEdited) describeAs(host, 'Later');
      guestSaves(id);
      await host.open(id);
      expect(openName(host)).toBe('By a guest');
      expect(toasts(host)).toEqual([
        expect.stringMatching(/waits for review.*any other changes again/),
      ]);
      await answered(refused());
      expect(openName(host)).toBe('By a guest');
      expect(shown(host)).toEqual({
        text: undefined,
        results: ['battle'],
        dirty: true,
      });
      host.close();
    },
  );

  it('says nothing when the row is read again under a day that nothing came after', async () => {
    const { id, host } = await hosting();
    const answered = await dayOnItsWay(host, id);
    guestSaves(id);
    await host.open(id);
    expect(openName(host)).toBe('By a guest');
    expect(toasts(host)).toEqual([]);
    expect(page(host).dirty).toBe(false);
    await answered(refused());
    host.close();
  });
});

describe('an unsent result on a row that another writer changed', () => {
  it.each(['reads it again', 'was closed', 'opened another campaign'])(
    'waits for the host when the page %s',
    async (what) => {
      const { b, id, host } = await hosting();
      host.campaign.getState().enqueueOutcome(result);
      host.campaign.setState((state) => ({
        campaign: { ...state.campaign!, description: 'Mine' },
      }));
      if (what === 'opened another campaign') await host.open(b);
      moveRow(id);
      let w = host;
      if (what === 'was closed') {
        host.close();
        w = openWindow();
      }
      w.toast.mockClear();
      await w.open(id);
      expect(w.campaign.getState().campaign?.description).not.toBe('Mine');
      expect(toasts(w)).toEqual([
        expect.stringMatching(
          /saved campaign is newer.*waits for review.*Save Now.*other changes/,
        ),
      ]);
      await expectOfferedOnTheRow(w, id);
      w.close();
    },
  );

  it.each(['a read', 'a read that can be stopped'])(
    'waits when a command of the room is followed by %s',
    async (how) => {
      const { id, host } = await hosting();
      host.campaign.getState().enqueueOutcome(result);
      moveRow(id);
      host.toast.mockClear();
      await page(host).refreshAfterCommittedCommand(
        { kind: 'committed', state: { campaignId: id } } as never,
        how === 'a read' ? undefined : { isCurrent: () => true },
      );
      expect(toasts(host)).toEqual([
        expect.stringMatching(/waits for review.*Save Now/),
      ]);
      await expectOfferedOnTheRow(host, id);
      host.close();
    },
  );

  it('is offered again by the next page until the host saves it', async () => {
    const { b, id } = await leftUnsent();
    moveRow(id);
    const w = openWindow();
    await w.open(id);
    await w.open(b);
    w.close();
    const next = openWindow();
    next.toast.mockClear();
    await next.open(id);
    expect(toasts(next)).toEqual([]);
    await expectOfferedOnTheRow(next, id);
    next.close();
  });

  it.each([
    ['waits there', { pendingBattleOutcomes: [result] }, ['battle'], []],
    ['was counted there', { processedBattleIds: ['battle'] }, [], ['battle']],
  ])(
    'is not taken twice when it %s already',
    async (_what, changes, waiting, counted) => {
      const { b, id } = await leftUnsent();
      moveRow(id, changes);
      const w = openWindow();
      await w.open(id);
      expect(results(w)).toEqual(waiting);
      expect(applied(w)).toEqual(counted);
      expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
      await w.open(b);
      expect(aside(id)).toBeNull();
      w.close();
    },
  );

  it.each(['is open', 'was closed'])(
    'has the host told of other changes that go when the page %s',
    async (what) => {
      const { id, host } = await hosting();
      host.campaign.setState((state) => ({
        campaign: { ...state.campaign!, description: 'Mine' },
      }));
      moveRow(id);
      let w = host;
      if (what === 'was closed') {
        host.close();
        w = openWindow();
      }
      w.toast.mockClear();
      if (w === host)
        await page(w).refreshAfterCommittedCommand({
          kind: 'committed',
          state: { campaignId: id },
        } as never);
      else await w.open(id);
      expect(openName(w)).toBe('By the room');
      expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
      expect(toasts(w)).toEqual([
        expect.stringMatching(/newer than your unsaved changes/),
      ]);
      w.close();
    },
  );

  it('says nothing when the row only lacks lists that are empty here', async () => {
    const { id, host } = await hosting();
    page(host).markDirty();
    const {
      pendingBattleOutcomes: _p,
      processedBattleIds: _c,
      ...body
    } = row(id).body;
    rows.set(id, { ...row(id), body });
    host.toast.mockClear();
    await host.open(id);
    expect(page(host)).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(toasts(host)).toEqual([]);
    host.close();
  });

  it('says nothing when the row is the very copy that was left', async () => {
    const { id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const save = hold(id, 'PUT', true);
    void host.save();
    await save.reached;
    host.close();
    const w = openWindow();
    await w.open(id);
    expect(results(w)).toEqual(['battle']);
    expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(toasts(w)).toEqual([]);
    w.close();
  });

  it('waits for review again when only the lost copy had counted it', async () => {
    const { id, host } = await hosting();
    // The server can tell that the row is not the save under way.
    server.receipts = true;
    host.campaign.getState().enqueueOutcome(result);
    const save = hold(id, 'PUT');
    void host.campaign.getState().retryOutcomeApplication('battle');
    await save.reached;
    expect(applied(host)).toEqual(['battle']);
    host.close();
    moveRow(id);
    const w = openWindow();
    await w.open(id);
    await expectOfferedOnTheRow(w, id);
    w.close();
  });

  it('is named when the row has another result for its battle', async () => {
    const { id, host } = await hosting();
    markMissingResult(host);
    host.close();
    moveRow(id);
    const w = openWindow();
    await w.open(id);
    expect(applied(w)).toEqual([]);
    expect(page(w).dirty).toBe(false);
    expect(toasts(w)).toEqual([
      expect.stringMatching(/battle result could not be kept/),
    ]);
    w.close();
  });
});

/** The host counted a battle whose outcome is no longer in this browser. */
function markMissingResult(host: Window): void {
  host.campaign.setState({ processedBattleIds: ['gone'] });
  host.campaign.setState((state) => ({
    campaign: { ...state.campaign!, processedBattleIds: ['gone'] },
  }));
}

describe('an unsent result of an open page whose save is refused', () => {
  it.each([
    ['another writer', false],
    ['another writer', true],
    ['a lost connection', false],
    ['a lost connection', true],
  ] as const)(
    'reports a lost result after %s, even with a waiting result (%s)',
    async (cause, waiting) => {
      const { id, host } = await hosting();
      if (waiting) host.campaign.getState().enqueueOutcome(result);
      markMissingResult(host);
      host.toast.mockClear();
      const save = hold(id, 'PUT');
      const saving = host.save();
      await save.reached;
      await save.release(
        cause === 'another writer'
          ? conflictWith(id, 'By the room')
          : new TypeError('Failed to fetch'),
      );
      await saving;
      expect(applied(host)).toEqual([]);
      expect(results(host)).toEqual(waiting ? ['battle'] : []);
      expect(page(host).dirty).toBe(waiting);
      expect(toasts(host)).toEqual([
        expect.stringMatching(
          /save failed.*rolled back.*battle result could not be kept/,
        ),
      ]);
      expect(toasts(host)[0].includes('waits for review')).toBe(waiting);
      expect(host.toast).toHaveBeenCalledWith(
        expect.objectContaining({ duration: 0 }),
      );
      host.close();
    },
  );

  it.each([
    ['another writer', (id: string) => conflictWith(id, 'By the room')],
    ['a lost connection', () => new TypeError('Failed to fetch')],
  ])('still waits after %s, also on the next page', async (what, answer) => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const save = hold(id, 'PUT');
    const change = host.campaign.getState().updateCampaign({ name: 'Refused' });
    await save.reached;
    host.toast.mockClear();
    await save.release(answer(id));
    await change;
    const name = what === 'another writer' ? 'By the room' : 'Host';
    expect(openName(host)).toBe(name);
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    expect(toasts(host)).toEqual([
      expect.stringMatching(/rolled back.*waits for review.*not saved/),
    ]);
    host.close();
    const w = openWindow();
    await w.open(b);
    w.close();
    await expectKeptForTheHost(id);
  });

  it.each([
    ['another writer', (id: string) => conflictWith(id, 'By the room')],
    ['a lost connection', () => new TypeError('Failed to fetch')],
  ])('waits again when it was counted before %s', async (_what, answer) => {
    const { id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const save = hold(id, 'PUT');
    void host.campaign.getState().retryOutcomeApplication('battle');
    await save.reached;
    expect(applied(host)).toEqual(['battle']);
    await save.release(answer(id));
    expect(applied(host)).toEqual([]);
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    host.close();
  });

  it('still waits when it could not be saved before a day', async () => {
    const { b, id, host } = await hosting();
    host.campaign.getState().enqueueOutcome(result);
    const save = hold(id, 'PUT');
    const day = host.campaign.getState().advanceDay();
    await save.reached;
    await save.release(new TypeError('Failed to fetch'));
    await day;
    expect(results(host)).toEqual(['battle']);
    expect(page(host).dirty).toBe(true);
    await host.open(b);
    host.close();
    await expectKeptForTheHost(id);
  });
});
