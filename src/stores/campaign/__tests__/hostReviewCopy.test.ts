/**
 * @jest-environment-options {"storageQuota":500000}
 */
/**
 * A host reviews the unsaved copy another window left, after this page saved a
 * newer one. The copy is the only place with those edits, so only the host's
 * own choice may end it: no read, save, reload or newer row does.
 */
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  hold,
  installDelayedServer,
  openName,
  page,
  puts,
  row,
  settle,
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

const text = (w: Window) => w.campaign.getState().campaign?.description;
const describeAs = (w: Window, description: string) =>
  w.campaign.setState((s) => ({ campaign: { ...s.campaign!, description } }));
const results = (w: Window) =>
  w.campaign.getState().pendingBattleOutcomes.map(({ matchId }) => matchId);
const toasts = (w: Window) =>
  w.toast.mock.calls.map(([{ message }]) => message);
const committed = (campaignId: string) =>
  ({ kind: 'committed', state: { campaignId } }) as never;

/** The room or another device stored the campaign once more. */
function moveRow(id: string, changes: object = {}) {
  const { version, body, ...rest } = row(id);
  const moved = { ...body, name: 'By the room', ...changes };
  rows.set(id, { ...rest, version: version + 1, body: moved });
}

/** A saved campaign of a host that two windows have open, and a solo one. */
async function twoWindows() {
  const solo = await newCampaign('Solo');
  localStorage.clear();
  const w = openWindow();
  const id = w.campaign
    .getState()
    .createCampaign(
      'Host',
      'davion',
      {},
      { coopSession: createHostCoopSession('AAA234', 'match-a') },
    );
  w.roster.getState().initRoster(id);
  expect((await w.save()).status).toBe('saved');
  const other = openWindow();
  await other.open(id);
  return { solo, id, w, other };
}

/** The other window closed with an edit and a result; this page saved its own. */
async function editsLeft() {
  const all = await twoWindows();
  all.other.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle'));
  describeAs(all.other, 'Other window');
  all.other.close();
  describeAs(all.w, 'This page');
  expect((await all.w.save()).status).toBe('saved');
  expect(all.w.copies.holdsForeignEdits(all.id)).toBe(true);
  puts.length = 0;
  all.w.toast.mockClear();
  return all;
}

/** Review Changes on the save card opens the campaign again. */
async function reviewing() {
  const all = await editsLeft();
  await all.w.open(all.id);
  return all;
}

function expectHeld(w: Window, id: string) {
  expect({ text: text(w), results: results(w) }).toEqual({
    text: 'Other window',
    results: ['battle'],
  });
  expect(page(w)).toMatchObject({
    dirty: true,
    saveState: 'conflict',
    conflictServerRecord: { version: row(id).version },
    saveConflict: { localBaseVersion: 1, currentVersion: row(id).version },
  });
  expect(puts).toEqual([]);
  expect(toasts(w)).toEqual([]);
}

describe('the review of a copy another window left a host', () => {
  it('shows the copy and changes nothing on the server', async () => {
    const { id, w } = await reviewing();
    expectHeld(w, id);
    await jest.advanceTimersByTimeAsync(120_000);
    expect((await w.save()).status).toBe('conflict');
    expectHeld(w, id);
    expect(row(id).body.description).toBe('This page');
    w.close();
  });

  it('ends with the choice of the server version, which keeps only the result', async () => {
    const { id, w } = await reviewing();
    expect(await page(w).resolveConflictTakeServer()).toBe(true);
    await settle();
    expect(text(w)).toBe('This page');
    expect(results(w)).toEqual(['battle']);
    expect(row(id).body.pendingBattleOutcomes).toHaveLength(1);
    expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(w.copies.holdsForeignEdits(id)).toBe(false);
    w.close();
    const next = openWindow();
    await next.open(id);
    expect(page(next)).toMatchObject({ dirty: false, saveState: 'saved' });
    next.close();
  });

  it.each([
    ['a read', (w: Window, id: string) => w.open(id)],
    [
      'a command of the room',
      (w: Window, id: string) =>
        page(w).refreshAfterCommittedCommand(committed(id)),
    ],
    [
      'a guarded read',
      (w: Window, id: string) =>
        page(w).refreshAfterCommittedCommand(committed(id), {
          isCurrent: () => true,
        }),
    ],
  ])('stands while the server moves on and %s finds it', async (_how, read) => {
    const { id, w } = await reviewing();
    const { conflictServerRecord } = page(w);
    await read(w, id);
    // The same row again: a question on show is still about it.
    expect(page(w).conflictServerRecord).toBe(conflictServerRecord);
    moveRow(id);
    await read(w, id);
    expectHeld(w, id);
    expect(await page(w).resolveConflictTakeServer()).toBe(true);
    expect(openName(w)).toBe('By the room');
    w.close();
  });

  it('stands on the next page, also when its first read fails', async () => {
    const { id, w } = await reviewing();
    w.close();
    const next = openWindow();
    server.down = true;
    await next.open(id);
    expect(page(next).saveState).toBe('error');
    describeAs(next, 'Other window');
    server.down = false;
    expect((await next.save()).status).toBe('error');
    expect(puts).toEqual([]);
    next.toast.mockClear();
    await next.open(id);
    expectHeld(next, id);
    next.close();
  });

  it('stands when a second read fails or an edit arrives during it', async () => {
    const { id, w } = await reviewing();
    server.down = true;
    await w.open(id);
    expectHeld(w, id);
    server.down = false;
    const read = hold(id, 'GET');
    const opening = w.open(id);
    await read.reached;
    w.campaign.setState((s) => ({
      campaign: { ...s.campaign!, name: 'Edited in the review' },
    }));
    await read.release();
    await opening;
    expectHeld(w, id);
    expect(openName(w)).toBe('Edited in the review');
    w.close();
  });

  it('stands when the host visits another campaign', async () => {
    const { id, solo, w } = await reviewing();
    await w.open(solo);
    expect(openName(w)).toBe('Solo');
    await w.open(id);
    expectHeld(w, id);
    w.close();
    const next = openWindow();
    await next.open(solo);
    await next.open(id);
    expectHeld(next, id);
    next.close();
  });

  it('stands when the host changes something or advances the day', async () => {
    const { id, w } = await reviewing();
    await w.campaign.getState().updateCampaign({ name: 'Renamed' });
    await w.campaign.getState().advanceDay();
    w.toast.mockClear();
    expectHeld(w, id);
    w.close();
  });

  it.each(['reloads', 'visits another campaign'])(
    'is asked for also when the page %s first',
    async (what) => {
      const { id, solo, w } = await editsLeft();
      let next = w;
      if (what === 'reloads') {
        w.close();
        next = openWindow();
      } else await w.open(solo);
      await next.open(id);
      expectHeld(next, id);
      next.close();
    },
  );

  it('takes the edits a window that is still open wrote last', async () => {
    const { id, w, other } = await twoWindows();
    describeAs(w, 'This page');
    expect((await w.save()).status).toBe('saved');
    other.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle'));
    describeAs(other, 'Other window');
    puts.length = 0;
    w.toast.mockClear();
    await w.open(id);
    expectHeld(w, id);
    w.close();
    other.close();
  });

  it('keeps the room of the server, not an earlier one of the copy', async () => {
    const { id, w } = await editsLeft();
    const coopSession = createHostCoopSession('BBB234', 'match-b');
    moveRow(id, { coopSession });
    await w.open(id);
    expectHeld(w, id);
    expect(w.campaign.getState().campaign?.coopSession).toEqual(
      row(id).body.coopSession,
    );
    w.close();
  });

  it('leaves the copy where it is when the browser has no room to open it', async () => {
    const { id, w } = await editsLeft();
    const setItem = Storage.prototype.setItem;
    const full = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (value.includes('Other window'))
          throw new DOMException('full', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
    await w.open(id);
    expect(text(w)).toBe('This page');
    expect(w.copies.holdsForeignEdits(id)).toBe(true);
    full.mockRestore();
    await w.open(id);
    expectHeld(w, id);
    w.close();
  });
});

describe('a copy that needs no choice', () => {
  it('waits for Save Now when the server has nothing newer', async () => {
    const { id, w, other } = await twoWindows();
    describeAs(other, 'Other window');
    other.close();
    await w.open(id);
    expect(text(w)).toBe('Other window');
    expect(page(w)).toMatchObject({ dirty: true, saveState: 'idle' });
    expect((await w.save()).status).toBe('saved');
    expect(row(id).body.description).toBe('Other window');
    w.close();
  });

  it('is taken without a word when the server has all of it', async () => {
    const { id, w, other } = await twoWindows();
    describeAs(other, 'Same');
    other.close();
    describeAs(w, 'Same');
    expect((await w.save()).status).toBe('saved');
    w.toast.mockClear();
    await w.open(id);
    expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
    expect(w.copies.holdsForeignEdits(id)).toBe(false);
    expect(toasts(w)).toEqual([]);
    w.close();
  });
});

describe('a copy that is opened while a day is being saved', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const lost = () => new TypeError('Failed to fetch');
  const refused = () =>
    reply(403, {
      kind: 'refused',
      code: 'CAMPAIGN_NOT_CONVERGED',
      reason: 'behind',
      error: 'Not every player has caught up.',
    });
  const answers = [
    ['refused', refused],
    ['lost', lost],
    ['stored', () => undefined],
  ] as const;
  const dateOf = (w: Window) =>
    w.campaign.getState().campaign!.currentDate.getTime();
  const rowDate = (id: string) => Date.parse(row(id).body.currentDate);

  /** The other window's edits wait, on the row or, `behind`, on an older one. */
  async function copyLeft(behind: boolean) {
    if (behind) return editsLeft();
    const all = await twoWindows();
    all.other.campaign.getState().enqueueOutcome(emptyCombatOutcome('battle'));
    describeAs(all.other, 'Other window');
    all.other.close();
    puts.length = 0;
    all.w.toast.mockClear();
    return all;
  }

  /** The page has its own campaign, and the other copy still waits whole. */
  async function expectCopyStillWaits(w: Window, id: string) {
    expect(text(w)).toBe(row(id).body.description);
    expect(results(w)).toEqual([]);
    expect(w.copies.holdsForeignEdits(id)).toBe(true);
    await w.open(id);
    expect({ text: text(w), results: results(w) }).toEqual({
      text: 'Other window',
      results: ['battle'],
    });
    expect(page(w).dirty).toBe(true);
  }

  describe.each([
    ['on the saved row', false],
    ['on an older row', true],
  ])('and was made %s', (_where, behind) => {
    it.each(answers)(
      'waits when the day started before the read answered and is %s',
      async (how, answer) => {
        const { id, w } = await copyLeft(behind);
        const start = dateOf(w);
        const read = hold(id, 'GET');
        const opening = w.open(id);
        await read.reached;
        const save = hold(id, 'PUT');
        const day = w.campaign.getState().advanceDay();
        await read.release();
        await opening;
        await save.reached;
        await save.release(answer());
        expect(Boolean(await day)).toBe(how === 'stored');
        // The day counts exactly when the server has it.
        expect(dateOf(w) - start).toBe(how === 'stored' ? DAY : 0);
        expect(rowDate(id)).toBe(dateOf(w));
        expect(puts).toHaveLength(1);
        await expectCopyStillWaits(w, id);
        w.close();
      },
    );

    it.each(answers)(
      'waits when it is opened under the day, which is then %s',
      async (how, answer) => {
        const { id, w } = await copyLeft(behind);
        const start = dateOf(w);
        const save = hold(id, 'PUT');
        const day = w.campaign.getState().advanceDay();
        await save.reached;
        await w.open(id);
        await save.release(answer());
        expect(Boolean(await day)).toBe(how === 'stored');
        expect(dateOf(w) - start).toBe(how === 'stored' ? DAY : 0);
        expect(rowDate(id)).toBe(dateOf(w));
        await expectCopyStillWaits(w, id);
        w.close();
      },
    );
  });

  it.each([
    ['is saved with the day when it opens before', true],
    ['waits when it opens after', false],
  ])('%s the pilots a day waits for', async (_what, isOpenFirst) => {
    const { id, w } = await twoWindows();
    w.roster.setState({
      pilots: [{ pilotId: 'pilot', pilotName: 'Pilot' } as never],
    });
    expect((await w.save()).status).toBe('saved');
    const other = openWindow();
    await other.open(id);
    describeAs(other, 'Other window');
    other.close();
    const start = dateOf(w);
    const vault = hold('pilots', 'GET');
    const day = w.campaign.getState().advanceDay();
    await vault.reached;
    // Nothing is sent yet, so the save card still offers the copy.
    expect(page(w).saveState).toBe('saved');
    expect(w.copies.holdsForeignEdits(id)).toBe(true);
    const read = hold(id, 'GET');
    const opening = w.open(id);
    await read.reached;
    if (isOpenFirst) await read.release();
    await vault.release(reply(200, { pilots: [] }));
    if (!isOpenFirst) await read.release();
    await opening;
    expect(await day).not.toBeNull();
    expect(dateOf(w) - start).toBe(DAY);
    expect(rowDate(id)).toBe(dateOf(w));
    expect(row(id).body.description).toBe(
      isOpenFirst ? 'Other window' : undefined,
    );
    expect(w.copies.holdsForeignEdits(id)).toBe(!isOpenFirst);
    w.close();
  });

  it('waits when the read fails, and the day goes on', async () => {
    const { id, w } = await copyLeft(false);
    const start = dateOf(w);
    const read = hold(id, 'GET');
    const opening = w.open(id);
    await read.reached;
    const day = w.campaign.getState().advanceDay();
    await read.release(lost());
    await opening;
    expect(await day).not.toBeNull();
    expect(rowDate(id) - start).toBe(DAY);
    await expectCopyStillWaits(w, id);
    w.close();
  });

  it.each(answers)(
    'opens when the host left and came back before the day is %s',
    async (_how, answer) => {
      const { id, solo, w } = await copyLeft(false);
      const save = hold(id, 'PUT');
      const day = w.campaign.getState().advanceDay();
      await save.reached;
      await w.open(solo);
      await w.open(id);
      await save.release(answer());
      await day;
      expect({ text: text(w), results: results(w) }).toEqual({
        text: 'Other window',
        results: ['battle'],
      });
      w.close();
    },
  );

  it('opens when it is of another campaign than the day', async () => {
    const { id, solo, w, other } = await twoWindows();
    await other.open(solo);
    describeAs(other, 'Other window');
    other.close();
    const save = hold(id, 'PUT');
    const day = w.campaign.getState().advanceDay();
    await save.reached;
    await w.open(solo);
    expect(openName(w)).toBe('Solo');
    expect(text(w)).toBe('Other window');
    await save.release();
    await day;
    expect(text(w)).toBe('Other window');
    w.close();
  });
});
