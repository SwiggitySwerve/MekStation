/**
 * @jest-environment-options {"storageQuota":500000}
 */
/**
 * One campaign browser, two windows: each window is its own module registry
 * (its own stores), both share the jsdom localStorage and one fake server
 * that refuses a PUT whose baseVersion is not the row's version.
 */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  channels,
  FakeChannel,
  fakeServer,
  newCampaign,
  openWindow,
  rows,
  server,
} from './campaignWindows.test-helpers';
import {
  countCopies,
  leaveOldCopy,
  oldSalvage,
} from './unreadCampaignCopies.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const pilot = (name: string) =>
  ({
    pilotId: `pilot-${name}`,
    pilotName: name,
    status: 'active',
    primaryRole: 'Pilot',
    rankIndex: 0,
    xp: 0,
  }) as never;

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  server.down = false;
  channels.clear();
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Window A renames while the server is unreachable, then is closed. */
async function editThatNeverLeft(a: ReturnType<typeof openWindow>) {
  server.down = true;
  a.rename('Typed while the server was down');
  await a.save();
  expect(a.persistence.getState().saveState).toBe('error');
  server.down = false;
}

it('keeps an unsaved edit when another window opens another campaign', async () => {
  const y = await newCampaign('Y');
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  await editThatNeverLeft(a);

  await openWindow().open(y);

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.campaign.getState().campaign?.name).toBe(
    'Typed while the server was down',
  );
});

it('shows a conflict for an unsaved edit that another window wrote over', async () => {
  const x = await newCampaign('X');
  const b = openWindow();
  await b.open(x);
  const a = openWindow();
  await a.open(x);
  await editThatNeverLeft(a);

  void b.campaign.getState().updateCampaign({ description: 'from B' });
  await b.save();

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.persistence.getState().saveState).toBe('conflict');
});

it('keeps a waiting battle result when another window saves', async () => {
  const x = await newCampaign('X');
  const b = openWindow();
  await b.open(x);
  const a = openWindow();
  await a.open(x);
  server.down = true;
  const log = Array.from({ length: 20 }, (_, sequence) => ({ sequence }));
  a.campaign.getState().enqueueOutcome({
    matchId: 'match-1',
    contractId: null,
    scenarioId: null,
    report: { log },
    unitDeltas: [],
  } as unknown as ICombatOutcome);
  await a.save();
  server.down = false;

  void b.campaign.getState().updateCampaign({ description: 'from B' });
  await b.save();

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.campaign.getState().pendingBattleOutcomes).toEqual([
    expect.objectContaining({ matchId: 'match-1', report: { log } }),
  ]);
});

it('does not bring back a roster change the server refused', async () => {
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  const b = openWindow();
  await b.open(x);

  a.roster.getState().addPilot(pilot('Alice'));
  a.persistence.getState().markDirty();
  await a.save();
  b.roster.getState().addPilot(pilot('Bob'));
  b.persistence.getState().markDirty();
  await b.save();
  expect(b.persistence.getState().saveState).toBe('conflict');
  a.rename('A carries on');
  await a.save();
  expect(rows.get(x)?.version).toBe(3);

  const reopened = openWindow();
  await reopened.open(x);
  reopened.rename('One more edit');
  await reopened.save();
  expect(
    rows.get(x)?.body.rosterProjection?.pilots.map((p) => p.pilotId),
  ).toEqual(['pilot-Alice']);
});

it('does not bring back a force dropped by "Use Server Version"', async () => {
  const x = await newCampaign('X');
  const y = await newCampaign('Y');
  const a = openWindow();
  await a.open(x);
  const b = openWindow();
  // Window B came to X from another campaign, so it holds a forces store.
  await b.open(y);
  await b.open(x);
  a.rename('A saved first');
  await a.save();

  expect(b.campaign.getState().forcesStore).not.toBeNull();
  await b.forces.addForce('Bravo, to be discarded');
  await b.save();
  expect(b.persistence.getState().saveState).toBe('conflict');
  await b.persistence.getState().resolveConflictTakeServer();

  // Mission launch calls the campaign store's saveCampaign.
  await b.campaign.getState().saveCampaign();
  await b.save();
  expect(
    Array.from(
      b.campaign.getState().campaign?.forces.values() ?? [],
      (force) => force.name,
    ),
  ).not.toContain('Bravo, to be discarded');
});

it('keeps an unsaved edit when the same window opens another campaign', async () => {
  const y = await newCampaign('Y');
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  await editThatNeverLeft(a);

  await a.open(y);
  expect(a.campaign.getState().campaign?.name).toBe('Y');
  await a.open(x);

  expect(a.campaign.getState().campaign?.name).toBe(
    'Typed while the server was down',
  );
  await a.save();
  expect(rows.get(x)?.body.name).toBe('Typed while the server was down');
  expect(localStorage.getItem(`unsaved-campaign-${x}`)).toBeNull();
});

it('keeps the hire of an unsaved roster, and saves it once reopened', async () => {
  const y = await newCampaign('Y');
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  server.down = true;
  a.roster.getState().addPilot(pilot('Alice'));
  a.persistence.getState().markDirty();
  await a.save();
  server.down = false;
  await openWindow().open(y);

  const reopened = openWindow();
  await reopened.open(x);
  await reopened.save();
  expect(
    rows.get(x)?.body.rosterProjection?.pilots.map((p) => p.pilotId),
  ).toEqual(['pilot-Alice']);
});

it('does not bother another window with edits already refused in this one', async () => {
  const x = await newCampaign('X');
  const a = openWindow();
  await a.open(x);
  const b = openWindow();
  await b.open(x);
  a.rename('From A');
  await a.save();
  b.rename('From B');
  await b.save();
  expect(b.persistence.getState().saveState).toBe('conflict');
  a.rename('A carries on');
  await a.save();

  const reopened = openWindow();
  await reopened.open(x);
  expect(reopened.persistence.getState().saveState).toBe('saved');
  expect(reopened.campaign.getState().campaign?.name).toBe('A carries on');
});

it.each(['a third window', 'this window'])(
  'opens the newest edits in the same window and keeps those %s put aside',
  async (whose) => {
    const a = await newCampaign('A');
    const b = await newCampaign('B');
    localStorage.clear();
    const [here, one, two] = [openWindow(), openWindow(), openWindow()];
    for (const window of [here, one, two]) await window.open(a);
    await editThatNeverLeft(whose === 'this window' ? here : two);
    // An unsaved edit left for another campaign is put aside.
    await here.open(b);
    server.down = true;
    one.rename('The newest');
    server.down = false;
    one.close();
    two.close();

    await here.open(a);
    expect(here.campaign.getState().campaign?.name).toBe('The newest');
    expect((await here.save()).status).toBe('saved');
    here.close();
    // The next page offers the other ones.
    const next = openWindow();
    await next.open(a);
    expect(next.campaign.getState().campaign?.name).toBe(
      'Typed while the server was down',
    );
    expect(next.persistence.getState().saveState).toBe('conflict');
    next.close();
  },
);

describe('unsaved edits that several windows have of one campaign', () => {
  type Window = ReturnType<typeof openWindow>;
  const nameIn = (w: Window) => w.campaign.getState().campaign?.name;

  async function threeWindows() {
    const a = await newCampaign('A');
    const b = await newCampaign('B');
    localStorage.clear();
    const [here, one, two] = [openWindow(), openWindow(), openWindow()];
    for (const window of [here, one, two]) await window.open(a);
    return { a, b, here, one, two };
  }

  function renameOffline(window: Window, name: string) {
    server.down = true;
    window.rename(name);
    server.down = false;
  }

  /**
   * What a player finds who opens A, settles what is there, opens B, and comes
   * back until A has nothing unsaved. Every step is one the pages offer.
   */
  async function settleAll(a: string, b: string) {
    const found: (string | undefined)[] = [];
    const page = openWindow();
    await page.open(a);
    while (page.persistence.getState().dirty) {
      found.push(nameIn(page));
      const { saveState, resolveConflictTakeServer } =
        page.persistence.getState();
      if (saveState === 'conflict') await resolveConflictTakeServer();
      else expect((await page.save()).status).toBe('saved');
      await page.open(b);
      expect(nameIn(page)).toBe('B');
      await page.open(a);
    }
    page.close();
    expect(localStorage.getItem(`unsaved-campaign-${a}`)).toBeNull();
    return found;
  }

  it.each(['open', 'create'])(
    'keeps those of two closed windows when a page with another campaign is to %s one',
    async (how) => {
      const { a, b, here, one, two } = await threeWindows();
      await here.open(b);
      renameOffline(two, 'Window two');
      renameOffline(one, 'Window one');
      one.close();
      two.close();
      if (how === 'open') await here.open(await newCampaign('New'));
      else here.campaign.getState().createCampaign('New', 'davion');
      expect(nameIn(here)).toBe('New');
      here.close();
      expect(await settleAll(a, b)).toEqual(['Window one', 'Window two']);
    },
  );

  it.each(['older', 'newer'])(
    'keeps its own and %s ones when a page opens another campaign',
    async (what) => {
      const { a, b, here, one } = await threeWindows();
      const names = [
        [one, 'Window one'],
        [here, 'This page'],
      ] as const;
      const inOrder = what === 'older' ? names : [...names].reverse();
      for (const [window, name] of inOrder) renameOffline(window, name);
      one.close();
      await here.open(b);
      expect(nameIn(here)).toBe('B');
      here.close();
      expect(await settleAll(a, b)).toEqual(
        inOrder.map(([, name]) => name).reverse(),
      );
    },
  );

  it.each([false, true])(
    'keeps its own refused ones and newer ones when it opens another campaign (the other window has left it: %s)',
    async (left) => {
      const { a, b, here, one, two } = await threeWindows();
      two.rename('Saved first');
      await two.save();
      here.rename('This page');
      await here.save();
      expect(here.persistence.getState().saveState).toBe('conflict');
      renameOffline(one, 'Window one');
      if (left) await one.open(b);
      one.close();
      two.close();
      await here.open(b);
      here.close();
      expect(await settleAll(a, b)).toEqual(['Window one', 'This page']);
    },
  );

  it('keeps those of both when a third window edits the campaign too', async () => {
    const { a, b, here, one, two } = await threeWindows();
    renameOffline(two, 'Window two');
    renameOffline(one, 'Window one');
    // Its own second edit replaces its first, and no other window's.
    renameOffline(here, 'This page');
    renameOffline(one, 'Window one again');
    renameOffline(here, 'This page again');
    expect(localStorage.getItem(`unsaved-campaign-${a}`)).not.toContain(
      'This page',
    );
    for (const window of [here, one, two]) window.close();
    expect(await settleAll(a, b)).toEqual([
      'This page again',
      'Window one again',
      'Window two',
    ]);
  });

  it('goes on with the newest in a new tab, and gives each its own roster', async () => {
    const { a, b, here, one, two } = await threeWindows();
    for (const [window, name] of [
      [two, 'two'],
      [one, 'one'],
    ] as const) {
      server.down = true;
      window.roster.getState().addPilot(pilot(name));
      server.down = false;
      renameOffline(window, `Window ${name}`);
      window.close();
    }
    await here.open(b);
    here.close();

    const page = openWindow();
    for (const name of ['one', 'two']) {
      await page.open(a);
      expect(nameIn(page)).toBe(`Window ${name}`);
      expect(page.roster.getState().pilots).toMatchObject([
        { pilotName: name },
      ]);
      await page.open(b);
      if (name === 'two') break;
      await page.open(a);
      expect((await page.save()).status).toBe('saved');
      await page.open(b);
    }
    page.close();
  });

  it('gives the newest edits their own roster from under the copy of another window', async () => {
    const { a, b, here, one, two } = await threeWindows();
    for (const [window, name] of [
      [one, 'one'],
      [two, 'two'],
    ] as const) {
      server.down = true;
      window.roster.getState().addPilot(pilot(name));
      server.down = false;
      renameOffline(window, `Window ${name}`);
      if (name === 'one') await here.open(b);
    }
    // B now takes both shared keys. Only the campaign of A comes back there.
    here.rename('B edited');
    await here.save();
    renameOffline(one, 'Window one again');
    for (const window of [here, one, two]) window.close();

    const next = openWindow();
    await next.open(a);
    expect(nameIn(next)).toBe('Window one again');
    expect(next.roster.getState().pilots).toMatchObject([{ pilotName: 'one' }]);
    next.close();
  });

  it('keeps the older ones of a page that goes on with newer ones', async () => {
    const { a, b, here, one } = await threeWindows();
    renameOffline(here, 'This page');
    await here.open(b);
    renameOffline(one, 'Window one');
    await one.open(b);
    one.close();
    await here.open(a);
    expect(nameIn(here)).toBe('Window one');
    expect((await here.save()).status).toBe('saved');
    here.close();
    expect(await settleAll(a, b)).toEqual(['This page']);
  });

  describe('after a reload without the server', () => {
    /** The page is loaded again on its unsaved edits, beside another window. */
    async function reloaded() {
      const { a, b, here, one } = await threeWindows();
      renameOffline(here, 'Before the reload');
      const next = openWindow();
      server.down = true;
      await next.open(a);
      server.down = false;
      expect(nameIn(next)).toBe('Before the reload');
      return { a, b, here, one, next };
    }

    it.each(['edits', 'saves'])(
      'asks once about each when the page %s after another window did',
      async (what) => {
        const { a, b, here, one, next } = await reloaded();
        here.close();
        renameOffline(one, 'Window one');
        await next.open(a);
        expect(nameIn(next)).toBe('Before the reload');
        if (what === 'edits') renameOffline(next, 'After the reload');
        else expect((await next.save()).status).toBe('saved');
        one.close();
        next.close();
        expect(await settleAll(a, b)).toEqual(
          what === 'edits'
            ? ['After the reload', 'Window one']
            : ['Window one'],
        );
      },
    );

    it('keeps them when the page goes on with those of the other window', async () => {
      const { a, b, here, one, next } = await reloaded();
      here.close();
      renameOffline(one, 'Window one');
      await next.open(b);
      await one.open(b);
      one.close();
      await next.open(a);
      expect(nameIn(next)).toBe('Window one');
      expect((await next.save()).status).toBe('saved');
      next.close();
      expect(await settleAll(a, b)).toEqual(['Before the reload']);
    });

    it('keeps later edits of the page it was a second tab of', async () => {
      const { a, b, here, one, next } = await reloaded();
      renameOffline(here, 'First tab, later');
      renameOffline(one, 'Window one');
      renameOffline(next, 'Second tab');
      for (const window of [here, one, next]) window.close();
      expect(await settleAll(a, b)).toEqual([
        'Second tab',
        'Window one',
        'First tab, later',
      ]);
    });
  });

  describe('when they fill the browser storage', () => {
    const FULL = "this browser's storage is full";
    const spare = (id: string) =>
      localStorage.getItem(`unsaved-campaign-${id}`);
    const stored = () => ({ ...localStorage });

    /** An unsaved edit of `size` characters, by a window that then closes. */
    function fill(window: Window, name: string, size: number) {
      server.down = true;
      window.roster.getState().addPilot(pilot(name));
      void window.campaign
        .getState()
        .updateCampaign({ name, description: 'x'.repeat(size) });
      server.down = false;
      window.close();
    }

    /** The page has A or B open, and there is no room to put more aside. */
    async function full(windows: number, open: 'A' | 'B' = 'A') {
      const link = await threeWindows();
      if (open === 'B') await link.here.open(link.b);
      if (windows === 1) fill(link.one, 'Window one', 300_000);
      else {
        fill(link.two, 'Window two', 170_000);
        fill(link.one, 'Window one', 170_000);
      }
      link.here.toast.mockClear();
      const all = ['Window one', 'Window two'].slice(0, windows);
      return { ...link, all, before: stored() };
    }

    it.each([1, 2])(
      'an edit waits on its page beside those of %s closed windows, says so, and is saved',
      async (windows) => {
        const { a, b, here, all, before } = await full(windows);
        expect(() => renameOffline(here, 'This page')).toThrow(FULL);
        server.down = false;
        expect(() => here.rename('This page again')).toThrow(FULL);
        await Promise.resolve();
        expect(nameIn(here)).toBe('This page again');
        expect(here.copies.isEditOnlyHere(a)).toBe(true);
        expect(stored()).toEqual(before);
        expect(here.toast).toHaveBeenCalledTimes(1);
        expect(here.toast).toHaveBeenCalledWith(
          expect.objectContaining({
            message: expect.stringMatching(
              /only on this page.*Keep this page open until the campaign is saved/,
            ),
          }),
        );

        expect((await here.save()).status).toBe('saved');
        expect(rows.get(a)?.body.name).toBe('This page again');
        expect(here.copies.isEditOnlyHere(a)).toBe(false);
        expect(here.copies.holdsForeignEdits(a)).toBe(true);
        here.close();
        expect(await settleAll(a, b)).toEqual(all);
      },
    );

    it('keeps each roster with its own edits', async () => {
      const { a, b, here } = await full(2);
      // As a hire does it: the roster changes, then the campaign is marked.
      here.roster.getState().addPilot(pilot('here'));
      here.persistence.getState().markDirty();
      await Promise.resolve();
      expect(here.toast).toHaveBeenCalledTimes(1);
      expect((await here.save()).status).toBe('saved');
      expect(rows.get(a)?.body.rosterProjection?.pilots).toMatchObject([
        { pilotName: 'here' },
      ]);
      here.close();
      const page = openWindow();
      for (const name of ['Window one', 'Window two']) {
        await page.open(a);
        expect(page.roster.getState().pilots).toMatchObject([
          { pilotName: name },
        ]);
        await page.persistence.getState().resolveConflictTakeServer();
        expect(page.roster.getState().pilots).toMatchObject([
          { pilotName: 'here' },
        ]);
        await page.open(b);
      }
      page.close();
      expect(spare(a)).toBeNull();
    });

    it('an edit of another campaign leaves them alone', async () => {
      const { a, b, here, all, before } = await full(2, 'B');
      expect(() => here.rename('B')).toThrow(FULL);
      expect(stored()).toEqual(before);
      expect((await here.save()).status).toBe('saved');
      expect(rows.get(b)?.version).toBe(2);
      here.close();
      expect(await settleAll(a, b)).toEqual(all);
    });

    it('says nothing of an edit that is taken back at once', async () => {
      const { a, here } = await full(2);
      here.campaign.setState({ dayAdvanceInFlight: true });
      expect(() => here.rename('This page')).toThrow(FULL);
      await Promise.resolve();
      expect(here.toast).not.toHaveBeenCalled();
      expect(spare(a)).toContain('Window two');
      here.close();
    });

    it('opens no copy over the edits of a third campaign', async () => {
      const { a, b, here, one, two } = await threeWindows();
      fill(two, 'Window two', 170_000);
      await one.open(b);
      fill(one, 'B edited', 200_000);
      const before = stored();
      await here.open(a);
      expect(here.persistence.getState().errorMessage).toMatch(
        /^B edited has unsaved changes and this browser's storage is full/,
      );
      expect(stored()).toEqual(before);
      here.close();
    });
  });

  it('forgets all of them with a deleted campaign', async () => {
    const { a, b, here, one, two } = await threeWindows();
    renameOffline(two, 'Window two');
    renameOffline(one, 'Window one');
    await here.open(b);
    expect(here.copies.keptCampaigns()).toMatchObject([
      { id: a, name: 'Window one' },
    ]);
    here.copies.forgetUnsavedCopy(a);
    expect(here.copies.holdsForeignEdits(a)).toBe(false);
    expect(here.copies.keptCampaigns()).toEqual([]);
    for (const window of [here, one, two]) window.close();
  });
});

it('leaves another campaign its own roster when a trade beside it is not made', async () => {
  const a = await newCampaign('A');
  const b = await newCampaign('B');
  localStorage.clear();
  const here = openWindow();
  await here.open(b);
  const other = openWindow();
  await other.open(a);
  server.down = true;
  other.roster.getState().addPilot(pilot('Ann'));
  other.rename('A edited');
  server.down = false;
  // The shared roster is then B's, and stays so when only A's name changes.
  here.roster.getState().addPilot(pilot('Bob'));
  expect((await here.save()).status).toBe('saved');
  server.down = true;
  other.rename('A changed');
  server.down = false;
  const refused = await here.trade.saveTrade(() => ({
    applied: false,
    reason: 'Too expensive',
  }));
  expect(refused.reason).toBe('Too expensive');
  other.close();
  here.close();

  const next = openWindow();
  await next.open(a);
  expect(next.campaign.getState().campaign?.name).toBe('A changed');
  expect(next.roster.getState().pilots).toMatchObject([{ pilotName: 'Ann' }]);
  expect((await next.save()).status).toBe('saved');
  expect(rows.get(a)?.body.rosterProjection?.pilots).toMatchObject([
    { pilotName: 'Ann' },
  ]);
  next.close();
});

describe('copies older versions left, with two windows', () => {
  type Window = ReturnType<typeof openWindow>;
  const held = (w: Window) => countCopies(w.campaign.getState().campaign!);
  const oldCopy = (id: string) => localStorage.getItem(`campaign-${id}`);

  /** The row and both windows hold a campaign an older version saved. */
  async function twoWindows() {
    const x = await newCampaign('X');
    const row = rows.get(x)!;
    rows.set(x, { ...row, body: { ...row.body, ...oldSalvage(['old-1']) } });
    localStorage.clear();
    const a = openWindow();
    await a.open(x);
    const b = openWindow();
    await b.open(x);
    leaveOldCopy(a.campaign.getState().campaign!);
    expect([held(a), held(b)]).toEqual([2, 2]);
    return { x, a, b };
  }

  it("keeps them while another window's edit is unsaved", async () => {
    const { x, a, b } = await twoWindows();
    await editThatNeverLeft(b);
    await a.save();
    expect(held(a)).toBe(2);
    expect(oldCopy(x)).not.toBeNull();
  });

  it('keeps them while an unsaved copy is put aside', async () => {
    const { x, a, b } = await twoWindows();
    await editThatNeverLeft(b);
    a.rename('From A');
    await a.save();
    expect(localStorage.getItem(`unsaved-campaign-${x}`)).not.toBeNull();
    expect(held(a)).toBe(2);
    expect(oldCopy(x)).not.toBeNull();
  });

  it('drops them in both at once and stays without a conflict', async () => {
    const { x, a, b } = await twoWindows();
    await Promise.all([a.save(), b.save()]);
    expect(oldCopy(x)).toBeNull();
    for (const [index, w] of [a, b, a].entries()) {
      await w.open(x);
      w.rename(`Change ${index}`);
      await w.save();
      expect(w.persistence.getState().saveState).toBe('saved');
      expect(held(w)).toBe(0);
      expect(rows.get(x)!.body.name).toBe(`Change ${index}`);
    }
  });

  it('asks nothing when a window that still has them makes the same change', async () => {
    const { x, a, b } = await twoWindows();
    await a.save();
    await b.open(x);
    expect([held(a), held(b)]).toEqual([0, 2]);
    a.rename('Same name');
    b.rename('Same name');
    await a.save();
    await b.save();
    expect(b.persistence.getState().saveState).toBe('saved');
  });

  it('drops the copy an older version in another window writes again', async () => {
    const { x, a } = await twoWindows();
    await a.save();
    expect(oldCopy(x)).toBeNull();
    leaveOldCopy(a.campaign.getState().campaign!);
    await a.save();
    expect(oldCopy(x)).toBeNull();
  });

  it("drops them on a host's page after its own save", async () => {
    const { x, a } = await twoWindows();
    void a.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('ABC234', 'match-1'),
    });
    await a.save();
    expect(held(a)).toBe(0);
    expect(oldCopy(x)).toBeNull();
    expect(a.persistence.getState()).toMatchObject({
      dirty: false,
      saveState: 'saved',
    });
  });
});

describe('saves announced between windows', () => {
  const settle = () => jest.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    Object.assign(globalThis, { BroadcastChannel: FakeChannel });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'BroadcastChannel');
  });

  async function twoWindows() {
    const x = await newCampaign('X');
    channels.clear();
    const a = openWindow();
    await a.open(x);
    const b = openWindow();
    await b.open(x);
    return { x, a, b };
  }

  it('shows a save of one window in the other, which can then save too', async () => {
    const { x, a, b } = await twoWindows();
    a.rename('From A');
    a.roster.getState().addPilot(pilot('Alice'));
    await a.save();
    await settle();

    expect(b.campaign.getState().campaign?.name).toBe('From A');
    expect(b.roster.getState().pilots.map((p) => p.pilotId)).toEqual([
      'pilot-Alice',
    ]);
    expect(b.persistence.getState().dirty).toBe(false);

    void b.campaign.getState().updateCampaign({ description: 'From B' });
    await b.save();
    await settle();
    expect(rows.get(x)?.version).toBe(3);
    expect(a.campaign.getState().campaign?.description).toBe('From B');
    expect(a.campaign.getState().campaign?.name).toBe('From A');
  });

  it('reads the save once its own day is done, without a warning', async () => {
    const { a, b } = await twoWindows();
    b.toast.mockClear();
    b.campaign.setState({ dayAdvanceInFlight: true });
    a.rename('From A');
    await a.save();
    await settle();
    expect(b.campaign.getState().campaign?.name).toBe('X');

    b.campaign.setState({ dayAdvanceInFlight: false });
    await settle();
    expect(b.campaign.getState().campaign?.name).toBe('From A');
    expect(b.toast).not.toHaveBeenCalled();
  });

  it('asks nothing when both windows made the very same change', async () => {
    const { x, a, b } = await twoWindows();
    a.rename('Same name');
    await jest.advanceTimersByTimeAsync(5);
    b.rename('Same name');
    await a.save();
    await settle();

    expect(b.persistence.getState()).toMatchObject({
      saveState: 'saved',
      dirty: false,
      baseVersion: 2,
    });
    expect(b.toast).not.toHaveBeenCalled();
    void b.campaign.getState().updateCampaign({ description: 'From B' });
    await b.save();
    expect(rows.get(x)).toMatchObject({
      version: 3,
      body: { name: 'Same name', description: 'From B' },
    });
  });

  it('ends a session in both windows without a question', async () => {
    const { x, a, b } = await twoWindows();
    const session = createHostCoopSession('ABC234', 'match-ended');
    void a.campaign.getState().updateCampaign({ coopSession: session });
    await a.save();
    await settle();
    expect(b.campaign.getState().campaign?.coopSession).toEqual(session);

    // B has not heard of a change A saves together with the session's end.
    channels.clear();
    void a.campaign.getState().updateCampaign({ description: 'From A' });
    await a.save();
    await a.session.leaveEndedCoopSession('match-ended');
    await b.session.leaveEndedCoopSession('match-ended');
    await settle();

    expect(b.persistence.getState().saveState).toBe('saved');
    expect(b.campaign.getState().campaign?.description).toBe('From A');
    expect(rows.get(x)?.body.coopSession).toBeUndefined();
  });

  it('ends the session in a version that still holds it', async () => {
    const { x, a, b } = await twoWindows();
    void a.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('ABC234', 'match-ended'),
    });
    await a.save();
    await settle();
    channels.clear();
    void a.campaign.getState().updateCampaign({ description: 'From A' });
    await a.save();
    await b.session.leaveEndedCoopSession('match-ended');

    expect(b.persistence.getState().saveState).toBe('saved');
    expect(rows.get(x)?.body.description).toBe('From A');
    expect(rows.get(x)?.body.coopSession).toBeUndefined();
  });

  it("says nothing while a host's own change is still being answered", async () => {
    const { a, b } = await twoWindows();
    void a.campaign.getState().updateCampaign({
      coopSession: createHostCoopSession('ABC234', 'match-live'),
    });
    await a.save();
    await settle();
    b.toast.mockClear();
    // A committed change shows here before the window has read the saved row.
    b.persistence.getState().markDirty();
    await a.save();
    await settle();
    expect(b.toast).not.toHaveBeenCalled();

    await b.persistence.getState().refreshAfterCommittedCommand({
      kind: 'committed',
      state: { campaignId: b.campaign.getState().campaign?.id as string },
    });
    await settle();
    expect(b.persistence.getState()).toMatchObject({
      dirty: false,
      saveState: 'saved',
      baseVersion: a.persistence.getState().baseVersion,
    });
    expect(b.toast).not.toHaveBeenCalled();
  });

  it('leaves a window with unsaved edits alone and tells it', async () => {
    const { a, b } = await twoWindows();
    b.rename('Typed in B');
    a.rename('From A');
    await a.save();
    await settle();

    expect(b.campaign.getState().campaign?.name).toBe('Typed in B');
    expect(b.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('changed in another window'),
      }),
    );
  });

  it('tells a window whose own save cannot reach the server', async () => {
    const { a, b } = await twoWindows();
    b.rename('Typed in B');
    a.rename('From A');
    // Only B is cut off.
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation((input, init) =>
        String(init?.body).includes('Typed in B')
          ? Promise.reject(new TypeError('Failed to fetch'))
          : fakeServer(input, init),
      );
    await a.save();
    await settle();

    expect(b.campaign.getState().campaign?.name).toBe('Typed in B');
    expect(b.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('changed in another window'),
      }),
    );
  });

  it('keeps an edit made while the other save is being read', async () => {
    const { a, b } = await twoWindows();
    a.rename('From A');
    const saved = a.save();
    // The answer to B's read is held back until B has typed.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await saved;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      await held;
      return fakeServer(input, init);
    });
    channels.forEach((channel) =>
      channel.onmessage?.({
        data: { campaignId: b.campaign.getState().campaign?.id, version: 9 },
      }),
    );
    await settle();
    b.rename('Typed in B');
    release();
    await settle();
    expect(b.campaign.getState().campaign?.name).toBe('Typed in B');
  });
});
