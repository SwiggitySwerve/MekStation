/** Copies put aside during a switch, in the same window or another one. */
import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { CAMPAIGN_ROSTER_STORE_NAME } from '@/services/persistence/browserStoreNames';

import {
  type Window,
  conflictWith,
  failures,
  hold,
  installDelayedServer,
  leftWhileSaving,
  openName,
  page,
  pass,
  puts,
  row,
  twoCampaigns,
} from './campaignLateAnswers.test-helpers';
import {
  channels,
  FakeChannel,
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

installDelayedServer();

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
  it.each([true, false])(
    'keeps a different first edit from the original window (sender left: %s)',
    async (left) => {
      const { a, b, w } = await twoCampaigns();
      const sender = openWindow();
      await sender.open(a);
      sender.rename('A sent');
      const put = hold(a, 'PUT', true);
      const saving = sender.save();
      await put.reached;
      if (left) await sender.open(b);
      w.rename('A edited in the first window');
      await w.open(b);
      await put.release();
      await saving;

      const reload = openWindow();
      await reload.open(a);
      expect(openName(reload)).toBe('A edited in the first window');
      expect(page(reload).saveState).toBe('conflict');
    },
  );

  it('forgets only the copy whose own save lands, under a newer one', async () => {
    const { a, b, w } = await twoCampaigns();
    const other = openWindow();
    await other.open(a);
    w.rename('A sent');
    const save = hold(a, 'PUT');
    const saving = w.save();
    await save.reached;
    await w.open(b);
    other.rename('A by the other');
    await other.open(b);
    await save.release();
    await saving;
    expect(row(a).body.name).toBe('A sent');
    const kept = localStorage.getItem(`unsaved-campaign-${a}`);
    expect(kept).toContain('A by the other');
    expect(kept).not.toContain('A sent');

    await w.open(a);
    expect(openName(w)).toBe('A by the other');
    expect(page(w).saveState).toBe('conflict');
    await page(w).resolveConflictTakeServer();
    expect(w.copies.holdsForeignEdits(a)).toBe(false);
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

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])(
    'keeps a rename in the other window during adoption (sender left: %s, editor left: %s)',
    async (left, editorLeft) => {
      const { a, b } = await twoCampaigns();
      const old = row(a);
      rows.delete(a);
      const original = openWindow();
      await original.open(a);
      const sender = openWindow();
      await sender.open(a);
      const adopt = hold(`${a}/adopt`, 'POST');
      const result = page(sender).adoptLegacyCampaign();
      await adopt.reached;
      if (left) await sender.open(b);
      original.rename('Later in the other window');
      if (editorLeft) await original.open(b);
      rows.set(a, old);
      await adopt.release(reply(201, old));
      expect(await result).toBe(true);
      if (!editorLeft) await original.open(b);
      const next = openWindow();
      await next.open(a);
      expect(openName(next)).toBe('Later in the other window');
      expect(page(next).dirty).toBe(true);
      await pass(3000);
      expect(row(a).body.name).toBe('A');
      expect(page(next).saveState).toBe('conflict');
      const reload = openWindow();
      await reload.open(a);
      expect(openName(reload)).toBe('Later in the other window');
      expect(page(reload).saveState).toBe('conflict');
    },
  );

  it.each([true, false])(
    'keeps a rename in the other window that reloads after the adoption (sender left: %s)',
    async (left) => {
      const { a, b } = await twoCampaigns();
      const old = row(a);
      rows.delete(a);
      const original = openWindow();
      await original.open(a);
      const sender = openWindow();
      await sender.open(a);
      const adopt = hold(`${a}/adopt`, 'POST');
      const result = page(sender).adoptLegacyCampaign();
      await adopt.reached;
      if (left) await sender.open(b);
      original.rename('Later in the other window');
      rows.set(a, old);
      await adopt.release(reply(201, old));
      expect(await result).toBe(true);
      const reload = openWindow();
      await reload.open(a);
      expect(openName(reload)).toBe('Later in the other window');
      expect(page(reload).dirty).toBe(true);
    },
  );

  /** The change is made, the answer never comes, and the page closes. */
  async function closedUnanswered(
    how: 'adoption' | 'first save',
    change: object = {},
  ) {
    const { a, w } = await takenOver(how);
    const { envelope } = JSON.parse(
      String(jest.mocked(fetch).mock.calls.at(-1)![1]!.body),
    );
    w.rename('Later');
    rows.set(a, { ...envelope, version: 1, instanceId: 'host-a', ...change });
    return a;
  }

  /** A new page opens `a` and has the time to save it. */
  async function reloaded(a: string) {
    jest.clearAllTimers();
    puts.length = 0;
    const next = openWindow();
    await next.open(a);
    await pass(3000);
    return next;
  }

  /** Two pages in turn show both changes and send none, until one is chosen. */
  async function expectBothKept(a: string) {
    const theirs = row(a);
    let next = await reloaded(a);
    for (const again of [true, false]) {
      expect(openName(next)).toBe('Later');
      expect(page(next)).toMatchObject({ saveState: 'conflict', dirty: true });
      expect(page(next).conflictServerRecord).toMatchObject({
        version: theirs.version,
        body: { name: theirs.body.name },
      });
      expect(puts).toEqual([]);
      expect(row(a)).toBe(theirs);
      if (again) next = await reloaded(a);
    }
    await page(next).resolveConflictTakeServer();
    next = await reloaded(a);
    expect(openName(next)).toBe(theirs.body.name);
    expect(page(next)).toMatchObject({ saveState: 'saved', dirty: false });
    expect(row(a)).toBe(theirs);
  }

  it('asks about a change made before a reload when the answer to the adoption never came', async () => {
    await expectBothKept(await closedUnanswered('adoption'));
  });

  it('saves a change made before a reload on top of its own first save', async () => {
    const a = await closedUnanswered('first save');
    const next = await reloaded(a);
    expect(puts).toEqual([{ to: a, holds: a }]);
    expect(row(a)).toMatchObject({ version: 2, body: { name: 'Later' } });
    expect(page(next)).toMatchObject({
      saveState: 'saved',
      dirty: false,
      baseVersion: 2,
    });
    const again = await reloaded(a);
    expect(openName(again)).toBe('Later');
    expect(page(again).saveState).toBe('saved');
    expect(puts).toEqual([]);
  });

  it.each([
    ['another device sent it', { originDeviceId: 'other-device' }],
    ['it was sent at another time', { savedAt: '3025-01-01T00:00:00.000Z' }],
    ['it was saved again', { version: 2 }],
  ])(
    'keeps both after a reload when the first record looks the same but %s',
    async (_what, change) => {
      await expectBothKept(await closedUnanswered('first save', change));
    },
  );

  it('keeps both after a reload when the first record has other contents', async () => {
    const a = await closedUnanswered('first save');
    rows.set(a, { ...row(a), body: { ...row(a).body, name: 'Theirs' } });
    await expectBothKept(a);
  });

  it.each([
    ['the same server', 'host-a'],
    ['another server', 'host-b'],
  ])(
    'knows its own later save after a reload only on the same server (%s)',
    async (_what, instanceId) => {
      const { a, w } = await twoCampaigns();
      w.rename('Sent');
      const save = hold(a, 'PUT', true);
      void w.save();
      await save.reached;
      w.rename('Later');
      rows.set(a, { ...row(a), instanceId });
      if (instanceId === 'host-b') return expectBothKept(a);
      const next = await reloaded(a);
      expect(row(a)).toMatchObject({ version: 3, body: { name: 'Later' } });
      expect(page(next)).toMatchObject({ saveState: 'saved', dirty: false });
    },
  );

  it('an unreadable copy put aside cannot turn an adoption into a failure', async () => {
    const { a, b, w, answer } = await takenOver('adoption');
    await w.open(b);
    const copy = JSON.parse(aside(a)!);
    localStorage.setItem(
      `unsaved-campaign-${a}`,
      JSON.stringify({ ...copy, campaign: '{' }),
    );
    await answer();
    expect(JSON.parse(aside(a)!).campaign).toBe('{');
    expect(page(w).campaignId).toBe(b);
  });

  it('an autosave for A does not write B after a fast adoption', async () => {
    const { a, b } = await twoCampaigns();
    const old = row(a);
    rows.delete(a);
    const w = openWindow();
    await w.open(a);
    await w.open(b);
    w.rename('B waits for autosave');
    await w.open(a);
    expect(page(w).legacyUnadopted).toBe(true);
    const adopt = hold(`${a}/adopt`, 'POST');
    const adopted = page(w).adoptLegacyCampaign();
    await adopt.reached;
    rows.set(a, old);
    await adopt.release(reply(201, old));
    expect(await adopted).toBe(true);
    await pass(3000);
    expect(puts).toEqual([]);
    expect(row(a).version).toBe(1);
    await w.open(b);
    expect(openName(w)).toBe('B waits for autosave');
  });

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

  /**
   * The first save lands, another device changes that campaign, and the answer
   * is lost. The receipt read then proves the save with the newer row.
   */
  async function answeredByNewerRow(a: string, arrive: () => Promise<void>) {
    const { headers } = jest
      .mocked(fetch)
      .mock.calls.findLast(
        ([url, init]) => init?.method === 'PUT' && String(url).includes(a),
      )![1]!;
    const proof = hold(a, 'GET');
    await arrive();
    await proof.reached;
    await proof.release(
      Object.assign(reply(200, row(a)), {
        headers: new Headers({
          [CAMPAIGN_CHANGES_HEADER]: '1',
          [CAMPAIGN_WRITE_ID_HEADER]: new Headers(headers).get(
            CAMPAIGN_WRITE_ID_HEADER,
          )!,
          [CAMPAIGN_WRITE_VERSION_HEADER]: '1',
        }),
      }),
    );
  }

  async function firstSaveLeft() {
    const { b } = await twoCampaigns();
    const w = openWindow();
    await w.open(b);
    const a = w.campaign.getState().createCampaign('A', 'davion') as string;
    w.roster.getState().initRoster(a);
    const save = hold(a, 'PUT');
    void w.save();
    await save.reached;
    const { envelope } = JSON.parse(
      String(jest.mocked(fetch).mock.calls.at(-1)![1]!.body),
    );
    const land = () => {
      rows.set(a, { ...envelope, version: 1, instanceId: 'host-a' });
      conflictWith(a, 'From another device');
    };
    const lose = () => save.release(new TypeError('Failed to fetch'));
    return { a, b, w, land, lose };
  }

  it.each([
    'and stays away',
    'and returns before the save lands',
    'and returns after the other device saved',
    'after a return',
  ])(
    'keeps a later edit and the change of another device when the player leaves %s',
    async (how) => {
      const { a, b, w, land, lose } = await firstSaveLeft();
      if (how === 'after a return') {
        await w.open(b);
        await w.open(a);
      }
      w.rename('Later here');
      await w.open(b);
      if (how === 'and returns before the save lands') await w.open(a);
      land();
      if (how === 'and returns after the other device saved') await w.open(a);
      await answeredByNewerRow(a, lose);
      await w.open(a);

      const reload = async () => {
        const next = openWindow();
        await next.open(a);
        return next;
      };
      for (const current of [w, await reload()]) {
        await pass(3000);
        expect(openName(current)).toBe('Later here');
        expect(page(current)).toMatchObject({
          campaignId: a,
          saveState: 'conflict',
          dirty: true,
          conflictServerRecord: {
            version: 2,
            body: { name: 'From another device' },
          },
        });
        expect(row(a)).toMatchObject({
          version: 2,
          body: { name: 'From another device' },
        });
      }
    },
  );

  it('asks at once in a campaign opened again, also after a reload', async () => {
    const { a, b, w, land, lose } = await firstSaveLeft();
    w.rename('Later here');
    await w.open(b);
    await w.open(a);
    land();
    await answeredByNewerRow(a, lose);
    // The page shows it without another read, and its copy does so too.
    expect(page(w)).toMatchObject({
      saveState: 'conflict',
      legacyUnadopted: false,
      saveConflict: { localBaseVersion: 1, currentVersion: 2 },
    });
    const next = openWindow();
    await next.open(a);
    await pass(3000);
    expect(openName(next)).toBe('Later here');
    expect(page(next).saveState).toBe('conflict');
    expect(row(a).body.name).toBe('From another device');
  });

  it('opens the change of another device when nothing was edited here', async () => {
    const { a, b, w, land, lose } = await firstSaveLeft();
    await w.open(b);
    land();
    await answeredByNewerRow(a, lose);
    expect(aside(a)).toBeNull();
    await w.open(a);
    expect(openName(w)).toBe('From another device');
    expect(page(w)).toMatchObject({ saveState: 'saved', dirty: false });
  });
});

it.each([true, false])(
  'ignores an older read of the same campaign (another request in between: %s)',
  async (inBetween) => {
    const { a, b, w } = await twoCampaigns();
    await w.open(b);
    const slow = hold(a, 'GET', true);
    void w.open(a);
    await slow.reached;
    if (inBetween) await w.open(b);
    await w.open(a);
    w.rename('A changed');
    await w.save();
    await slow.release();
    expect(page(w)).toMatchObject({ campaignId: a, baseVersion: 2 });
    w.rename('A changed again');
    await pass(3000);
    expect(page(w).saveState).toBe('saved');
    expect(row(a).body.name).toBe('A changed again');
  },
);
