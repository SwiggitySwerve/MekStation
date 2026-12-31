/**
 * What only the browser has of a co-op host's campaign, once its page is gone
 * and another page opens or creates a campaign. The host saves it: no page does
 * that alone, and a copy that owes nothing leaves no trace.
 */
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { hostEditsAfter, isUnsaved } from '../storedCampaignCopy';
import {
  hold,
  installDelayedServer,
  page,
  puts,
  row,
  type Window,
} from './campaignLateAnswers.test-helpers';
import {
  newCampaign,
  openWindow,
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

  it('does not go over a row that the room changed meanwhile', async () => {
    const { b, id } = await leftUnsent();
    const w = openWindow();
    await w.open(b);
    w.close();
    const moved = { ...row(id), version: row(id).version + 1 };
    rows.set(id, { ...moved, body: { ...moved.body, name: 'By the room' } });
    const next = openWindow();
    await next.open(id);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(next.campaign.getState().campaign?.name).toBe('By the room');
    expect(puts.filter(({ to }) => to === id)).toEqual([]);
    next.close();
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

  it('is not kept when its own page leaves it during the save', async () => {
    const { b, id, host } = await hosting();
    const save = hold(id, 'PUT');
    const change = host.campaign.getState().updateCampaign({ name: 'Late' });
    await save.reached;
    await host.open(b);
    expect(aside(id)).toBeNull();
    host.toast.mockClear();
    await save.release(new TypeError('Failed to fetch'));
    await change;
    expect(host.toast).toHaveBeenCalledTimes(1);
    expect(aside(id)).toBeNull();
    host.close();
  });
});
