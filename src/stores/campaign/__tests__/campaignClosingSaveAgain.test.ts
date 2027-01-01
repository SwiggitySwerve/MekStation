/**
 * A page that was hidden, came back and is closed: its edits are sent again
 * when no closing save on its way can hold them, and the read of the earlier
 * one changes nothing once the page has a newer answer.
 */
import {
  conflictWith,
  hold,
  installDelayedServer,
  openName,
  page,
  pass,
  puts,
  row,
  settle,
  twoCampaigns,
  type Window,
} from './campaignLateAnswers.test-helpers';
import { server } from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

installDelayedServer();

const hide = async (w: Window) => {
  page(w).flushPendingMutations();
  await settle();
};

/** A was changed, hidden and shown again; the read of its row has not answered. */
async function lookingForItsRow() {
  const opened = await twoCampaigns();
  opened.w.rename('A changed');
  await hide(opened.w);
  const read = hold(opened.a, 'GET', true);
  page(opened.w).reconcileAfterDiscardFlush();
  await read.reached;
  return { ...opened, read };
}

describe('closing again', () => {
  it('sends the edit whose first closing save was lost', async () => {
    const { a, w } = await twoCampaigns();
    w.rename('A changed');
    server.down = true;
    await hide(w);
    page(w).reconcileAfterDiscardFlush();
    await settle();
    server.down = false;
    await hide(w);
    expect(row(a)).toMatchObject({ version: 2, body: { name: 'A changed' } });
  });

  it('sends the edit made during a save that is answered while hidden', async () => {
    const { a, w } = await twoCampaigns();
    w.rename('A first');
    const save = hold(a, 'PUT', true);
    void w.save();
    await save.reached;
    w.rename('A second');
    await hide(w);
    await save.release();
    expect(row(a).body.name).toBe('A first');
    await hide(w);
    expect(row(a)).toMatchObject({ version: 3, body: { name: 'A second' } });
  });

  it('sends the edit whose save goes on from an own row and fails', async () => {
    const { a, w } = await twoCampaigns();
    w.rename('A first');
    const lost = hold(a, 'PUT', true);
    void w.save();
    await lost.reached;
    w.rename('A second');
    await hide(w);
    await lost.release(new TypeError('Failed to fetch'));
    const refused = hold(a, 'PUT');
    void w.save();
    await refused.reached;
    const again = hold(a, 'PUT');
    await refused.release();
    await again.reached;
    await again.release(new TypeError('Failed to fetch'));
    expect(page(w)).toMatchObject({ dirty: true, baseVersion: 2 });
    expect(row(a).body.name).toBe('A first');
    await hide(w);
    expect(row(a)).toMatchObject({ version: 3, body: { name: 'A second' } });
  });

  it('sends nothing twice while the first one can still hold the edit', async () => {
    const { w } = await twoCampaigns();
    w.rename('A changed');
    await hide(w);
    await hide(w);
    expect(puts).toHaveLength(1);
  });

  it('knows its own row when the first one arrived after all', async () => {
    const { a, w, read } = await lookingForItsRow();
    await hide(w);
    page(w).reconcileAfterDiscardFlush();
    await read.release();
    await pass(5000);
    expect(row(a).body.name).toBe('A changed');
    expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
  });
});

describe('the read of its row answers late', () => {
  it('keeps the conflict a newer read found', async () => {
    const { a, w, read } = await lookingForItsRow();
    conflictWith(a, 'From elsewhere');
    await w.open(a);
    const { saveConflict, baseVersion } = page(w);
    expect(page(w).saveState).toBe('conflict');
    puts.length = 0;
    await read.release();
    await pass(5000);
    expect(page(w)).toMatchObject({
      saveState: 'conflict',
      saveConflict,
      baseVersion,
    });
    expect(puts).toEqual([]);
  });

  it('leaves the copy a newer read brought up to date as saved', async () => {
    const { a, w, read } = await lookingForItsRow();
    await w.open(a);
    expect(page(w)).toMatchObject({ dirty: false, baseVersion: 2 });
    puts.length = 0;
    await read.release();
    expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
    await pass(5000);
    expect(puts).toEqual([]);
    expect(row(a).version).toBe(2);
  });

  it('never goes back to an older version than a save that ran meanwhile', async () => {
    const { a, w } = await twoCampaigns();
    w.rename('A changed');
    const save = hold(a, 'PUT');
    void w.save();
    await save.reached;
    w.rename('A closing');
    await hide(w);
    const read = hold(a, 'GET', true);
    page(w).reconcileAfterDiscardFlush();
    await read.reached;
    await save.release();
    expect(page(w)).toMatchObject({ dirty: false, baseVersion: 3 });
    w.rename('A third');
    await read.release();
    expect(page(w)).toMatchObject({ dirty: true, baseVersion: 3 });
    await pass(5000);
    expect(row(a)).toMatchObject({ version: 4, body: { name: 'A third' } });
  });

  it('still takes its own row, and saves the edit made since', async () => {
    const { a, w, read } = await lookingForItsRow();
    w.rename('A third');
    await read.release();
    expect(page(w)).toMatchObject({ dirty: true, baseVersion: 2 });
    await pass(5000);
    expect(row(a)).toMatchObject({ version: 3, body: { name: 'A third' } });
    expect(openName(w)).toBe('A third');
  });
});
