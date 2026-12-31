/**
 * @jest-environment-options {"storageQuota":500000}
 */
/**
 * A smaller storage quota exercises real quota failures without packing a multi-megabyte log in every case.
 * A browser can hold unsaved changes of a campaign when another document
 * creates one. The page is the real create route, in its own module registry.
 */
import {
  fakeServer,
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

const mockPush = jest.fn(async () => true);
const mockShowToast = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockPush,
    query: {},
    pathname: '/gameplay/campaigns/create',
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  toast: jest.fn(),
  useToast: () => ({ showToast: mockShowToast }),
}));

const realTimeout = window.setTimeout;

beforeEach(() => {
  localStorage.clear();
  rows.clear();
  server.down = false;
  mockPush.mockClear();
  mockShowToast.mockClear();
  // Autosaves and retries wait a second or more. A closed page has no timers.
  jest
    .spyOn(window, 'setTimeout')
    .mockImplementation(((run: () => void, ms?: number) =>
      (ms ?? 0) >= 1000 ? 0 : realTimeout(run, ms)) as typeof setTimeout);
  jest
    .spyOn(global, 'fetch')
    .mockImplementation(async (input, init) =>
      String(input).startsWith('/api/campaigns/')
        ? fakeServer(input, init)
        : reply(404, {}),
    );
});

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

/** A new document at the create route. */
function createPage() {
  jest.resetModules();
  const rtl = jest.requireActual<typeof import('@testing-library/react/pure')>(
    '@testing-library/react/pure',
  );
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { default: Page } = jest.requireActual<
    typeof import('@/pages/gameplay/campaigns/create')
  >('@/pages/gameplay/campaigns/create');
  const { useCampaignPersistenceStore } = jest.requireActual<
    typeof import('@/stores/campaign/useCampaignPersistenceStore')
  >('@/stores/campaign/useCampaignPersistenceStore');
  const { useCampaignStore: getCampaignStore } = jest.requireActual<
    typeof import('@/stores/campaign/useCampaignStore')
  >('@/stores/campaign/useCampaignStore');
  const { act, fireEvent, screen } = rtl;
  const view = rtl.render(createElement(Page));
  return {
    campaign: getCampaignStore(),
    error: () => screen.queryByTestId('name-error')?.textContent,
    load: (id: string) =>
      act(async () => {
        await useCampaignPersistenceStore.getState().loadCampaign(id);
      }),
    async submit() {
      const name = screen.queryByTestId('campaign-name-input');
      // After a refusal the page is still at its last step.
      if (name) {
        fireEvent.change(name, { target: { value: 'Second' } });
        for (let step = 0; step < 4; step += 1)
          fireEvent.click(screen.getByTestId('wizard-next-btn'));
      }
      await act(async () => {
        fireEvent.click(screen.getByTestId('wizard-submit-btn'));
      });
      for (let i = 0; i < 200 && !mockShowToast.mock.calls.length; i += 1)
        await act(async () => {
          await new Promise((done) => realTimeout(done, 10));
        });
    },
    close: () => view.unmount(),
  };
}

/** Campaign A is on the server; this window changes its name and roster. */
async function editedWindow(before?: () => void) {
  const id = await newCampaign('A');
  const one = openWindow();
  await one.open(id);
  before?.();
  server.down = true;
  one.roster.getState().replaceUnitsForCampaign(id, [
    {
      unitId: 'edit-1',
      unitRef: 'locust-lct-1v',
      unitSource: 'canonical',
      unitName: 'Locust',
      chassisVariant: 'LCT-1V',
      readiness: 'Ready',
    },
  ]);
  one.rename('A changed');
  expect(one.persistence.getState().dirty).toBe(true);
  return { id, one };
}

/** What a player gets who opens A after every page is gone. */
async function reopen(id: string) {
  const inStorage = Object.values({ ...localStorage }).some((text) =>
    String(text).includes('edit-1'),
  );
  const page = openWindow();
  await page.open(id);
  const found = {
    name: page.campaign.getState().campaign?.name,
    units: page.roster.getState().units.map(({ unitId }) => unitId),
    inStorage,
  };
  page.close();
  return found;
}

const kept = { name: 'A changed', units: ['edit-1'], inStorage: true };
const created = () =>
  expect(mockShowToast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: 'success' }),
  );

it('recovers the unsaved changes without a new campaign', async () => {
  const { id, one } = await editedWindow();
  one.close();
  server.down = false;
  expect(await reopen(id)).toEqual(kept);
});

it('keeps them when the app is opened again at the create page', async () => {
  const { id, one } = await editedWindow();
  window.dispatchEvent(new Event('pagehide'));
  one.close();
  server.down = false;
  const page = createPage();
  await page.submit();
  created();
  page.close();
  expect(rows.get(id)?.body.name).toBe('A');
  expect(await reopen(id)).toEqual(kept);
});

it('keeps them when the window with the changes closes after the creation', async () => {
  const { id, one } = await editedWindow();
  server.down = false;
  const page = createPage();
  await page.submit();
  created();
  page.close();
  one.close();
  expect(rows.get(id)?.body.name).toBe('A');
  expect(await reopen(id)).toEqual(kept);
});

it('keeps them when the create page was open before the changes', async () => {
  let page!: ReturnType<typeof createPage>;
  const { id, one } = await editedWindow(() => {
    page = createPage();
  });
  one.close();
  server.down = false;
  await page.submit();
  created();
  page.close();
  expect(await reopen(id)).toEqual(kept);
});

it('refuses to create over the edits when this page has read the campaign', async () => {
  const { id, one } = await editedWindow();
  one.close();
  server.down = false;
  const page = createPage();
  await page.load(id);
  await page.submit();
  expect(mockShowToast).toHaveBeenCalledWith({
    message: 'Your current campaign is still saving. Try again in a moment.',
    variant: 'error',
  });
  page.close();
  expect(await reopen(id)).toEqual(kept);
});

describe('with a battle result that fits in the browser only once', () => {
  // The page of the test before must not answer for the first campaign.
  beforeEach(() => jest.resetModules());

  /** A log of `size` characters that packing leaves nearly as long. */
  function resultOf(size: number): ICombatOutcome {
    let state = 1;
    const text = Array.from({ length: size / 5 }, () => {
      state = (state * 48_271) % 2_147_483_647;
      return state.toString(36).slice(-5).padStart(5, '0');
    }).join('');
    const event = {
      id: 'filler',
      gameId: 'battle',
      sequence: 0,
      timestamp: '',
      type: 'filler',
      turn: 1,
      phase: 'end',
      payload: { text },
    };
    return {
      version: COMBAT_OUTCOME_VERSION,
      matchId: 'battle',
      contractId: 'contract',
      scenarioId: null,
      endReason: CombatEndReason.Destruction,
      report: {
        version: 1,
        matchId: 'battle',
        winner: GameSide.Player,
        reason: 'destruction',
        turnCount: 1,
        units: [],
        mvpUnitId: null,
        log: [event] as unknown as ICombatOutcome['report']['log'],
      },
      unitDeltas: [],
      capturedAt: '3025-06-15T12:00:00Z',
    };
  }

  /** A page fought a battle of A, and closed before the server had the result. */
  async function resultOnlyHere(size = 310_000, beforeEdits?: () => void) {
    const { id, one } = await editedWindow(beforeEdits);
    one.campaign.getState().enqueueOutcome(resultOf(size));
    one.close();
    server.down = false;
    return id;
  }

  const stored = () => ({ ...localStorage });

  /** Opens A on a new page and returns what the player then has. */
  async function reopenResult(id: string, save = false) {
    const page = openWindow();
    await page.open(id);
    const { campaign, pendingBattleOutcomes } = page.campaign.getState();
    const found = {
      name: campaign?.name,
      units: page.roster.getState().units.map(({ unitId }) => unitId),
      results: pendingBattleOutcomes.map(({ matchId }) => matchId),
    };
    if (save) expect((await page.save()).status).toBe('saved');
    page.close();
    return found;
  }
  const whole = { name: 'A changed', units: ['edit-1'], results: ['battle'] };

  it('keeps an opened result until it can be saved before switching campaigns', async () => {
    const other = await newCampaign('B');
    localStorage.clear();
    const id = await resultOnlyHere();
    const page = openWindow();
    await page.open(id);
    expect(page.campaign.getState().pendingBattleOutcomes).toHaveLength(1);
    const before = stored();

    await page.open(other);
    expect(page.persistence.getState().errorMessage).toMatch(
      /A changed.*storage is full/,
    );
    expect(page.campaign.getState().campaign?.id).toBe(id);
    expect(stored()).toEqual(before);
    expect((await page.save()).status).toBe('saved');
    await page.open(other);
    expect(page.campaign.getState().campaign?.id).toBe(other);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('puts an opened result aside when both copies fit', async () => {
    const other = await newCampaign('B');
    localStorage.clear();
    const id = await resultOnlyHere(100_000);
    const page = openWindow();
    await page.open(id);
    await page.open(other);
    expect(page.campaign.getState().campaign?.id).toBe(other);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('protects a result written after the create page opened', async () => {
    let page!: ReturnType<typeof createPage>;
    const id = await resultOnlyHere(undefined, () => {
      page = createPage();
    });
    expect(page.campaign.getState().campaign?.name).toBe('A');
    const before = stored();
    await page.submit();
    expect(page.error()).toMatch(/A changed.*storage is full/);
    expect(mockPush).not.toHaveBeenCalled();
    expect(Array.from(rows.keys())).toEqual([id]);
    expect(stored()).toEqual(before);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('protects a result written while another page had no campaign open', async () => {
    const other = await newCampaign('B');
    localStorage.clear();
    const page = openWindow();
    const id = await resultOnlyHere();
    const before = stored();
    await page.open(other);
    expect(page.persistence.getState().errorMessage).toMatch(
      /A changed.*storage is full/,
    );
    expect(stored()).toEqual(before);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('creates nothing, says why, and leaves the result where it was', async () => {
    const id = await resultOnlyHere();
    const before = stored();
    const page = createPage();
    await page.submit();
    expect(mockShowToast).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith({
      message: expect.stringMatching(
        /^A changed has unsaved changes.*storage is full.*save it first/,
      ),
      variant: 'error',
    });
    expect(page.error()).toMatch(/^A changed.*storage is full/);
    expect(mockPush).not.toHaveBeenCalled();
    expect(page.campaign.getState().campaign?.id).toBe(id);
    expect(Array.from(rows.keys())).toEqual([id]);
    expect(stored()).toEqual(before);
    // The same page can be asked again.
    mockShowToast.mockClear();
    await page.submit();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' }),
    );
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('creates the campaign once the server has the result', async () => {
    const id = await resultOnlyHere();
    expect(await reopenResult(id, true)).toEqual(whole);
    const page = createPage();
    await page.submit();
    created();
    page.close();
    expect(rows.size).toBe(2);
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('creates the campaign when both copies fit', async () => {
    const id = await resultOnlyHere(100_000);
    const page = createPage();
    await page.submit();
    created();
    page.close();
    expect(rows.size).toBe(2);
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('opens no other campaign over it, and says why', async () => {
    const other = await newCampaign('B');
    localStorage.clear();
    const id = await resultOnlyHere();
    const before = stored();
    const page = openWindow();
    await page.open(other);
    expect(page.persistence.getState().errorMessage).toMatch(
      /^A changed has unsaved changes.*storage is full/,
    );
    expect(page.campaign.getState().campaign?.id).toBe(id);
    expect(stored()).toEqual(before);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  /** The page has B open, or A as it was, when another one leaves a result. */
  async function resultBeside(name: 'A' | 'B') {
    const other = await newCampaign('B');
    localStorage.clear();
    let page: ReturnType<typeof openWindow> | undefined;
    if (name === 'B') {
      page = openWindow();
      await page.open(other);
    }
    const id = await resultOnlyHere(undefined, () => {
      page ??= openWindow();
    });
    return { id, other, page: page! };
  }

  it('opens no third campaign over it on a page that has read another one', async () => {
    const third = await newCampaign('C');
    const { id, other, page } = await resultBeside('B');
    const before = stored();
    await page.open(third);
    expect(page.persistence.getState().errorMessage).toMatch(
      /^A changed has unsaved changes.*storage is full/,
    );
    expect(page.campaign.getState().campaign?.id).toBe(other);
    expect(stored()).toEqual(before);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });

  it('reads the open campaign again beside it', async () => {
    const { other, page } = await resultBeside('B');
    await page.open(other);
    expect(page.persistence.getState()).toMatchObject({
      saveState: 'saved',
      errorMessage: null,
    });
    page.close();
  });

  const refusable = {
    create: async (page: ReturnType<typeof openWindow>) => {
      try {
        page.campaign.getState().createCampaign('Second', 'davion');
        return 'done';
      } catch (error) {
        return String(error);
      }
    },
    order: async (page: ReturnType<typeof openWindow>) => {
      const { applied, reason } = await page.trade.saveTrade(() =>
        page.command.addAcquisitionRequest({
          partName: 'Medium Laser',
          quantity: 1,
          availability: AvailabilityRating.C,
          isConsumable: false,
        }),
      );
      return applied ? 'done' : reason;
    },
  };

  it.each([
    ['create', 'A', /Open it and save it first/],
    ['create', 'B', /Open it and save it first/],
    ['order', 'A', /open its campaign again to get them back/],
    ['order', 'B', /open its campaign again to get them back/],
  ] as const)(
    'brings it back in the tab whose %s it refused on %s, as the refusal says',
    async (kind, name, advice) => {
      const { id, page } = await resultBeside(name);
      expect(await refusable[kind](page)).toMatch(advice);
      await page.open(id);
      const { campaign, pendingBattleOutcomes } = page.campaign.getState();
      expect(campaign?.name).toBe('A changed');
      expect(pendingBattleOutcomes).toHaveLength(1);
      expect((await page.save()).status).toBe('saved');
      expect(rows.get(id)?.body.pendingBattleOutcomes).toHaveLength(1);
      expect(await refusable[kind](page)).toBe('done');
      page.close();
      expect(await reopenResult(id)).toEqual(whole);
    },
  );

  it.each(['open', 'create'] as const)(
    'refuses to %s beside the results of two windows until the newest is saved',
    async (how) => {
      const [other, third] = [await newCampaign('B'), await newCampaign('C')];
      localStorage.clear();
      const page = openWindow();
      await page.open(other);
      let two!: ReturnType<typeof openWindow>;
      const { id, one } = await editedWindow(() => {
        two = openWindow();
      });
      two.rename('Second window');
      two.campaign.getState().enqueueOutcome(resultOf(180_000));
      two.close();
      // One wrote first and closes with the newest.
      one.campaign.getState().enqueueOutcome(resultOf(180_000));
      one.close();
      server.down = false;
      const before = stored();

      const go = async () => {
        if (how === 'create') return refusable.create(page);
        await page.open(third);
        return page.persistence.getState().errorMessage ?? 'done';
      };
      expect(await go()).toMatch(
        /A changed has unsaved changes and this browser's storage is full\. Open it and save it first/,
      );
      expect(page.campaign.getState().campaign?.id).toBe(other);
      expect(stored()).toEqual(before);

      await page.open(id);
      expect(page.campaign.getState().campaign?.name).toBe('A changed');
      expect((await page.save()).status).toBe('saved');
      expect(await go()).toBe('done');
      page.close();
      expect(await reopenResult(id)).toMatchObject({
        name: 'Second window',
        results: ['battle'],
      });
    },
  );

  it('opens the result, not an older copy of the same window put aside', async () => {
    const other = await newCampaign('B');
    localStorage.clear();
    const { id, one } = await editedWindow();
    server.down = false;
    const page = openWindow();
    await page.open(other);
    expect(stored()).toHaveProperty([`unsaved-campaign-${id}`]);
    server.down = true;
    one.campaign.getState().enqueueOutcome(resultOf(310_000));
    one.close();
    server.down = false;
    await page.open(id);
    expect(page.campaign.getState().pendingBattleOutcomes).toHaveLength(1);
    page.close();
    expect(await reopenResult(id)).toEqual(whole);
  });
});
