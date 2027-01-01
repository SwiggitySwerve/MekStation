/**
 * An answer that arrives after its campaign was left. It must change nothing
 * the page knows about the campaign that is open now, and the change it answers
 * must be there when its own campaign is opened again.
 */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { createCoopCampaignMatch } from '@/lib/campaign/coop/createCoopCampaignMatch';
import { mintCoopCredential } from '@/lib/campaign/coop/localSeatCredentialStore';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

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
  type Answer,
  asked,
  settle,
  twoCampaigns,
} from './campaignLateAnswers.test-helpers';
import {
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

installDelayedServer();

/** What the page and its storage know about the open campaign. */
const known = (w: Window) => ({
  page: JSON.stringify(page(w)),
  stored: localStorage.getItem('campaign-store'),
  roster: w.roster.getState().campaignId,
});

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
    puts.length = 0;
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
      // The server can tell that the row is not the save under way.
      server.receipts = true;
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
    expect(openName(w)).toBe('A changed');
    expect(page(w).dirty).toBe(true);
    await save.release();
    expect(openName(w)).toBe('A changed');
    expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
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
    puts.length = 0;
    await read.release();
    await pass(5000);
    expect(puts).toEqual([]);
  });

  it('looks for the row of a lost closing save once', async () => {
    const { a, w } = await twoCampaigns();
    w.rename('A changed');
    server.down = true;
    page(w).flushPendingMutations();
    await settle();
    server.down = false;
    asked.length = 0;
    page(w).reconcileAfterDiscardFlush();
    await settle();
    page(w).reconcileAfterDiscardFlush();
    await settle();
    expect(asked.filter((one) => one.includes(a))).toHaveLength(1);
    await pass(5000);
    expect(row(a).body.name).toBe('A changed');
  });

  it('saves the open one though the page was hidden in the one before', async () => {
    const { a, b, w } = await twoCampaigns();
    w.rename('A changed');
    page(w).flushPendingMutations();
    await settle();
    await w.open(b);
    w.rename('B changed');
    asked.length = 0;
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

  it.each([true, false])(
    'opens the next one though the read after a hidden page answers first (it opens: %s)',
    async (opens) => {
      const { a, b, w } = await twoCampaigns();
      w.rename('A changed');
      page(w).flushPendingMutations();
      await settle();
      const read = hold(a, 'GET', true);
      page(w).reconcileAfterDiscardFlush();
      await read.reached;
      const next = hold(b, 'GET', true);
      const opening = page(w).loadCampaign(b);
      await next.reached;
      await read.release();
      await next.release(opens ? undefined : reply(503, {}));
      expect(await opening).toBe(opens);
      const now = opens ? b : a;
      expect(w.campaign.getState().campaign?.id).toBe(now);
      w.rename('Changed after that');
      await pass(3000);
      expect(row(now).body.name).toBe('Changed after that');
      expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
      if (opens) expect(row(a).body.name).toBe('A changed');
    },
  );

  it.each([true, false])(
    'opens the next one though a save waited for the first read (it opens: %s)',
    async (opens) => {
      const { a, b } = await twoCampaigns();
      const w = openWindow();
      const read = hold(a, 'GET');
      void page(w).loadCampaign(a);
      await read.reached;
      w.rename('A changed');
      void w.save();
      await settle();
      const next = hold(b, 'GET');
      const opening = page(w).loadCampaign(b);
      await next.reached;
      await read.release();
      await next.release(opens ? undefined : reply(503, {}));
      expect(await opening).toBe(opens);
      expect(w.campaign.getState().campaign?.id).toBe(opens ? b : a);
      if (opens) await w.open(a);
      await pass(3000);
      expect(openName(w)).toBe('A changed');
      expect(row(a).body.name).toBe('A changed');
      expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
    },
  );

  it.each([
    ['is still on its way', undefined],
    ['failed', () => reply(503, {})],
  ])(
    'opens the next one when the page was hidden and the first read %s',
    async (_what, answer) => {
      const { a, b } = await twoCampaigns();
      const w = openWindow();
      const read = hold(a, 'GET');
      const first = page(w).loadCampaign(a);
      await read.reached;
      w.rename('A changed');
      if (answer) {
        await read.release(answer());
        await first;
      }
      const next = hold(b, 'GET');
      const opening = page(w).loadCampaign(b);
      await next.reached;
      page(w).flushPendingMutations();
      await settle();
      page(w).reconcileAfterDiscardFlush();
      await settle();
      if (!answer) await read.release();
      // Longer than the autosave of A waits.
      await pass(2500);
      await next.release();
      expect(await opening).toBe(true);
      await pass(3000);
      expect(openName(w)).toBe('B');
      await w.open(a);
      await pass(3000);
      expect(row(a).body.name).toBe('A changed');
      expect(page(w)).toMatchObject({ dirty: false, saveState: 'saved' });
    },
  );

  it('shows the late save of one opened again while the page was hidden', async () => {
    const { a, b, w, save, result } = await leftWhileSaving();
    const again = hold(a, 'GET', true);
    const opening = page(w).loadCampaign(a);
    await again.reached;
    page(w).flushPendingMutations();
    await settle();
    page(w).reconcileAfterDiscardFlush();
    await settle();
    await save.release();
    await result;
    await again.release();
    await opening;
    await pass(3000);
    expect(openName(w)).toBe('A changed');
    w.rename('A changed again');
    await pass(3000);
    expect(page(w).saveState).toBe('saved');
    expect(row(a).body.name).toBe('A changed again');
    expect(row(b).body.name).toBe('B changed');
  });

  it.each([true, false])(
    'opens the next one during a resync that saves first (the save answers first: %s)',
    async (saveFirst) => {
      const { a, b, w } = await twoCampaigns();
      w.rename('A changed');
      const save = hold(a, 'PUT');
      void page(w).resyncToServer();
      await save.reached;
      const next = hold(b, 'GET');
      const opening = page(w).loadCampaign(b);
      await next.reached;
      if (saveFirst) await save.release();
      await next.release();
      if (!saveFirst) await save.release();
      expect(await opening).toBe(true);
      await pass(3000);
      expect(openName(w)).toBe('B');
      expect(row(a).body.name).toBe('A changed');
    },
  );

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

  it.each(['delayed', 'lost', 'offline', 'refused'])(
    'checks the room saved with A when its attachment answer is %s after B opens',
    async (answer) => {
      const { a, b, w } = await twoCampaigns();
      jest.mocked(mintCoopCredential).mockResolvedValue({
        wireToken: 'token',
        displayName: 'Host',
        token: { playerId: 'host' },
      } as never);
      const first = hold(a, 'PUT');
      const attached = hold(a, 'PUT', answer !== 'refused');
      jest.mocked(createCoopCampaignMatch).mockResolvedValue({
        matchId: 'match-1',
        roomCode: 'ROOM01',
      } as never);
      const hosted = w.session
        .hostOpenCampaign('password')
        .then(String, String);
      await first.reached;
      await first.release();
      await attached.reached;
      if (answer !== 'refused')
        expect(row(a).body.coopSession?.matchId).toBe('match-1');
      await w.open(b);
      if (answer === 'offline') server.down = true;
      await attached.release(
        answer === 'delayed'
          ? undefined
          : answer === 'refused'
            ? conflictWith(a, 'Changed elsewhere')
            : new TypeError('Failed to fetch'),
      );
      const outcome = await hosted;
      const closed = asked.includes('DELETE /api/multiplayer/matches/match-1');
      expect(closed).toBe(answer === 'refused');
      if (answer === 'offline') {
        expect(outcome).toMatch(/could not confirm/i);
        expect(w.toast).toHaveBeenCalledWith(
          expect.objectContaining({
            message: expect.stringMatching(/could not confirm/i),
          }),
        );
      } else if (answer === 'refused') expect(outcome).toMatch(/^Error/);
      else {
        expect(outcome).not.toMatch(/^Error/);
        expect(w.toast).not.toHaveBeenCalled();
      }
      expect(page(w).campaignId).toBe(b);
      expect(row(b).body.coopSession).toBeUndefined();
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
