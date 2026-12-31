/**
 * Campaigns index legacy-adoption offer (task 1.4, design D8).
 *
 * The spec puts the offer here: "a device with a pre-existing
 * browser-persisted campaign loads the campaigns index... the campaign
 * SHALL be offered for adoption". The card already rendered for a
 * store-only campaign; what was missing was any indication that this one
 * lives nowhere but the browser, and any way to do something about it.
 *
 * The discriminating case is the campaign created THIS session: it is
 * also store-only for a moment, but it is new rather than legacy and must
 * keep its ordinary first save.
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import {
  CAMPAIGN_LIST_OMISSIONS_HEADER,
  encodeCampaignListOmissions,
} from '@/lib/campaign/persistence';
import { noteOpenCampaign } from '@/stores/campaign/campaignVisit';

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    pathname: '/gameplay/campaigns',
    query: {},
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

jest.mock('@/pages-modules/gameplay/campaigns/CampaignCoopEntryPanel', () => ({
  CampaignCoopEntryPanel: ({
    onCleanupOwed,
  }: {
    onCleanupOwed: (owed: boolean) => void;
  }) => (
    <button
      data-testid="campaign-coop-entry"
      onClick={() => onCleanupOwed(true)}
    >
      Leave an Unfinished Campaign
    </button>
  ),
}));

interface MockCampaign {
  readonly id: string;
  readonly name: string;
  readonly factionId: string;
  readonly currentDate: Date;
  readonly forces: Map<string, unknown>;
  readonly missions: Map<string, unknown>;
  readonly finances: { readonly balance: { readonly amount: number } };
  readonly coopSession?: { readonly mode: 'host' | 'guest' };
}

const mockCampaignStoreState: {
  campaign: MockCampaign | null;
  rehydratedCampaignId: string | null;
  createCampaign: jest.Mock;
  createGuestMirrorCampaign: jest.Mock;
  getCampaign: jest.Mock;
} = {
  campaign: null,
  rehydratedCampaignId: null,
  createCampaign: jest.fn(),
  createGuestMirrorCampaign: jest.fn(),
  getCampaign: jest.fn(() => null),
};
const mockCampaignStoreApi = {
  getState: () => mockCampaignStoreState,
  getInitialState: () => mockCampaignStoreState,
  subscribe: () => () => undefined,
};
jest.mock('@/stores/campaign/useCampaignStore', () => ({
  useCampaignStore: () => mockCampaignStoreApi,
}));

jest.mock('@/stores/campaign/useCampaignRosterStore', () => ({
  useCampaignRosterStore: Object.assign(
    (selector: (state: object) => unknown) =>
      selector({ campaignId: 'campaign-browser-only', pilots: [] }),
    { getState: () => ({ pilots: [] }) },
  ),
}));

const mockToast = jest.fn();
jest.mock('@/components/shared/Toast', () => ({
  toast: (...args: unknown[]) => mockToast(...args),
}));

const mockSaveFailure: {
  errorMessage: string | null;
  saveRefusal: { message: string; code: string } | null;
} = { errorMessage: null, saveRefusal: null };
const mockLoadCampaign = jest.fn<Promise<boolean>, [string]>(async () => true);
const mockAdoptLegacyCampaign = jest.fn<Promise<boolean>, []>(async () => true);
/** What the page knows of the open campaign's last save. */
const mockSave: {
  campaignId: string | null;
  dirty: boolean;
  metadata: { lastSavedAt: string | null; instanceId?: string };
  lastPersistedCampaign?: MockCampaign;
} = { campaignId: null, dirty: false, metadata: { lastSavedAt: null } };
jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => {
  const getState = () => ({
    loadCampaign: mockLoadCampaign,
    adoptLegacyCampaign: mockAdoptLegacyCampaign,
    ...mockSaveFailure,
    ...mockSave,
  });
  return {
    hasUnsettledCampaignPersistence: () => false,
    useCampaignPersistenceStore: Object.assign(
      (selector: (state: ReturnType<typeof getState>) => unknown) =>
        selector(getState()),
      { getState },
    ),
  };
});

import CampaignsListPage from '@/pages/gameplay/campaigns/index';

const LEGACY_ID = 'campaign-browser-only';

function browserCampaign(): MockCampaign {
  return {
    id: LEGACY_ID,
    name: 'Grey Death Legion',
    factionId: 'mercenary',
    currentDate: new Date('3025-06-01T00:00:00.000Z'),
    forces: new Map([['lance', {}]]),
    missions: new Map(),
    finances: { balance: { amount: 5_000_000 } },
  };
}

/** The server lists nothing: this browser copy is all there is. */
function emptyServerList(): void {
  (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(async () => ({
    ok: true,
    json: async () => [],
    headers: { get: () => null },
  }));
}

describe('campaigns index legacy adoption offer', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockLoadCampaign.mockClear();
    mockAdoptLegacyCampaign.mockClear();
    mockToast.mockClear();
    mockSaveFailure.errorMessage = null;
    mockSaveFailure.saveRefusal = null;
    mockSave.campaignId = null;
    mockSave.dirty = false;
    mockSave.metadata = { lastSavedAt: null };
    mockSave.lastPersistedCampaign = undefined;
    mockCampaignStoreState.campaign = null;
    mockCampaignStoreState.rehydratedCampaignId = null;
    emptyServerList();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('offers only recovery for a cached record the server could not list', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    let respond!: (value: Partial<Response>) => void;
    const delayed = new Promise<Partial<Response>>((resolve) => {
      respond = resolve;
    });
    global.fetch = jest.fn().mockReturnValue(delayed);
    render(<CampaignsListPage />);
    expect(screen.getByText('Loading campaigns…')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Back to Gameplay/ }),
    ).toBeVisible();
    expect(screen.queryByTestId(`campaign-adopt-${LEGACY_ID}`)).toBeNull();
    await act(async () =>
      respond({
        ok: true,
        json: async () => [],
        headers: new Headers({
          [CAMPAIGN_LIST_OMISSIONS_HEADER]: encodeCampaignListOmissions([
            { id: LEGACY_ID, name: 'Unreadable', reason: 'corrupt' },
          ]),
        }),
      }),
    );
    expect(screen.getByRole('link', { name: 'Unreadable' })).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${LEGACY_ID}`,
    );
    expect(screen.queryByTestId(`campaign-card-${LEGACY_ID}`)).toBeNull();
    expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
  });

  it('labels a rehydrated browser copy the server does not list', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId(`campaign-legacy-${LEGACY_ID}`),
    ).toHaveTextContent(
      /^Only in This BrowserClearing this browser's data would delete this copy\.Save to Server$/,
    );
    expect(
      screen.getByRole('button', { name: 'Save to Server' }),
    ).toBeEnabled();
  });

  it.each([
    [
      'host',
      { mode: 'host', matchId: 'match-1' },
      /copy\. Saving keeps an active co-op session\. If the session has ended, save again as single-player\.Save/,
    ],
    ['host without a room', { mode: 'host' }, /^Only in This BrowserClearing/],
    [
      'guest',
      { mode: 'guest', matchId: 'match-1' },
      /^Only in This BrowserA co-op campaign you joined\. Clearing/,
    ],
  ] as const)(
    'explains the co-op copy before saving for %s',
    async (_who, coopSession, text) => {
      mockCampaignStoreState.campaign = { ...browserCampaign(), coopSession };
      mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
      await act(async () => {
        render(<CampaignsListPage />);
      });
      const notice = await screen.findByTestId(`campaign-legacy-${LEGACY_ID}`);
      expect(notice).toHaveTextContent(text);
      // The word is never broken at its hyphen, and no room is named by its ID.
      expect(notice).not.toHaveTextContent('match-1');
      const kept = [...notice.querySelectorAll('.whitespace-nowrap')];
      expect(kept.map((part) => part.textContent)).toEqual(
        notice.textContent!.match(/co-op/g) ?? [],
      );
    },
  );

  it('keeps a title above the text while it saves', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    mockAdoptLegacyCampaign.mockReturnValueOnce(new Promise(() => undefined));
    await act(async () => {
      render(<CampaignsListPage />);
    });
    const notice = screen.getByTestId(`campaign-legacy-${LEGACY_ID}`);
    expect(notice).toHaveClass('!bg-surface-raised/50');
    fireEvent.click(screen.getByTestId(`campaign-adopt-${LEGACY_ID}`));
    await act(async () => undefined);
    expect(notice).toHaveTextContent(/^SavingWaiting for the server…/);
    expect(notice).not.toHaveClass('!bg-surface-raised/50');
  });

  describe('the facts on the card', () => {
    const SAVED_AT = '2026-12-31T08:35:00.000Z';
    const INSTANCE = 'original-host';
    const facts = () =>
      screen.getByTestId(`campaign-card-${LEGACY_ID}`).textContent;
    const allFacts = /5,000,000 C-bills.*1 Force.*0 Missions.*0 Personnel/;

    /** Saves the open campaign; the server then lists it. */
    async function save(): Promise<void> {
      mockCampaignStoreState.campaign = browserCampaign();
      mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
      render(<CampaignsListPage />);
      const button = await screen.findByRole('button', {
        name: 'Save to Server',
      });
      expect(facts()).toMatch(allFacts);
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          {
            id: LEGACY_ID,
            name: 'Grey Death Legion',
            factionId: 'mercenary',
            currentDate: '3025-06-01T00:00:00.000Z',
            balance: 5_000_000,
            updatedAt: SAVED_AT,
            instanceId: INSTANCE,
          },
        ],
        headers: new Headers(),
      });
      fireEvent.click(button);
      const saved = await screen.findByText('Saved to the Server');
      // Nothing else about a campaign nobody shares.
      expect(saved.closest('[role="status"]')).toHaveTextContent(
        /^Saved to the ServerOpen$/,
      );
    }

    it('stay the same, in the same order, once the campaign is saved', async () => {
      mockSave.campaignId = LEGACY_ID;
      mockSave.metadata = { lastSavedAt: SAVED_AT, instanceId: INSTANCE };
      mockSave.lastPersistedCampaign = browserCampaign();
      await save();
      expect(facts()).toMatch(allFacts);
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await waitFor(() =>
        expect(mockRouterPush).toHaveBeenCalledWith(
          `/gameplay/campaigns/${LEGACY_ID}`,
        ),
      );
      expect(mockRouterPush).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['another window saved later', false, '2026-12-31T08:00:00.000Z'],
      ['this window has unsaved edits', true, SAVED_AT],
    ])(
      'leave out counts the saved record may not have: %s',
      async (_why, dirty, lastSavedAt) => {
        mockSave.campaignId = LEGACY_ID;
        mockSave.dirty = dirty;
        mockSave.metadata = { lastSavedAt, instanceId: INSTANCE };
        mockSave.lastPersistedCampaign = browserCampaign();
        await save();
        expect(facts()).toContain('5,000,000 C-bills');
        expect(facts()).not.toMatch(/1 Force|0 Missions/);
        expect(facts()).not.toContain('Open to see');
      },
    );

    it('does not borrow counts from another server with the same date', async () => {
      mockSave.campaignId = LEGACY_ID;
      mockSave.metadata = { lastSavedAt: SAVED_AT, instanceId: 'other-host' };
      mockSave.lastPersistedCampaign = browserCampaign();
      await save();
      expect(facts()).not.toMatch(/1 Force|0 Missions/);
    });

    it('takes the counts from the saved record, never the working copy', async () => {
      mockSave.campaignId = LEGACY_ID;
      mockSave.metadata = { lastSavedAt: SAVED_AT, instanceId: INSTANCE };
      mockSave.lastPersistedCampaign = {
        ...browserCampaign(),
        forces: new Map([
          ['lance', {}],
          ['support', {}],
        ]),
      };
      await save();
      expect(facts()).toContain('2 Forces');
    });

    /** The six facts of a card in their order, as they are seen. */
    const shown = (id: string) =>
      [
        ...screen.getByTestId(`campaign-card-${id}`).querySelector('.grid')!
          .children,
      ].map((fact) => {
        const seen = fact.cloneNode(true) as Element;
        seen.querySelectorAll('.sr-only').forEach((part) => part.remove());
        return seen.textContent;
      });

    it('leave out the counts that are not known, never as zero', async () => {
      mockCampaignStoreState.campaign = browserCampaign();
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          {
            id: 'listed',
            name: 'Listed Company',
            factionId: 'mercenary',
            currentDate: '3025-06-02T00:00:00.000Z',
            balance: 0,
          },
        ],
        headers: new Headers(),
      });
      render(<CampaignsListPage />);
      await screen.findByTestId('campaign-card-listed');
      expect(shown(LEGACY_ID)).toEqual([
        '6/1/3025',
        'Faction: Mercenary',
        '5,000,000 C-bills',
        '1 Force',
        '0 Missions',
        '0 Personnel',
      ]);
      // Under each other on every card, also where the counts before it miss.
      expect(screen.getByText('0 Personnel')).toHaveClass('xl:col-start-6');
      // An empty account is a fact; the counts are not known here.
      expect(shown('listed')).toEqual([
        '6/2/3025',
        'Faction: Mercenary',
        '0 C-bills',
      ]);
    });

    it("do not name a balance for a guest's copy", async () => {
      mockCampaignStoreState.campaign = {
        ...browserCampaign(),
        coopSession: { mode: 'guest' },
      };
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(shown(LEGACY_ID).slice(2)).toEqual([
        'Funds not shown',
        '1 Force',
        '0 Missions',
        '0 Personnel',
      ]);
    });
  });

  describe('the one filled button', () => {
    const filled = () =>
      [...document.querySelectorAll('button.bg-accent')].map(
        (button) =>
          `${button.closest('[data-testid^="campaign-card-"]')?.querySelector('h2')?.textContent ?? 'Page'}: ${button.textContent}`,
      );
    /** The server's list from now on: these campaigns by name. */
    const serve = (names: Record<string, string>, ok = true) => {
      global.fetch = jest.fn().mockResolvedValue({
        ok,
        json: async () =>
          Object.entries(names).map(([id, name]) => ({
            id,
            name,
            factionId: 'mercenary',
            currentDate: '3025-06-01T00:00:00.000Z',
          })),
        headers: new Headers(),
      });
    };
    const putAside = (id: string, name: string) =>
      localStorage.setItem(
        `unsaved-campaign-${id}`,
        JSON.stringify({
          window: 'one',
          campaign: JSON.stringify({
            state: {
              campaign: { ...browserCampaign(), id, name, forces: [] },
            },
          }),
          roster: null,
        }),
      );
    const show = async () => {
      await act(async () => {
        render(<CampaignsListPage />);
      });
    };
    const press = async (id: string) => {
      fireEvent.click(screen.getByTestId(`campaign-adopt-${id}`));
      await act(async () => undefined);
    };
    beforeEach(() => {
      mockCampaignStoreState.campaign = browserCampaign();
      mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    });
    afterEach(() => {
      localStorage.clear();
      mockLoadCampaign.mockImplementation(async () => true);
    });

    it('is New Campaign while there is nothing to save', async () => {
      mockCampaignStoreState.campaign = null;
      serve({ other: 'Other Company' });
      await show();
      expect(filled()).toEqual(['Page: New Campaign']);
    });

    it('is the save, then Open in its place', async () => {
      await show();
      expect(filled()).toEqual(['Grey Death Legion: Save to Server']);
      // Both take the whole line on a phone and the same width beside text.
      const place = ['min-w-32', 'max-md:w-full'];
      expect(screen.getByTestId(`campaign-adopt-${LEGACY_ID}`)).toHaveClass(
        ...place,
      );
      serve({ [LEGACY_ID]: 'Grey Death Legion' });
      await press(LEGACY_ID);
      expect(filled()).toEqual(['Grey Death Legion: Open']);
      expect(screen.getByRole('button', { name: 'Open' })).toHaveClass(
        ...place,
      );
      expect(screen.getByTestId('create-campaign-btn')).toBeEnabled();
    });

    it('is on one card only, and stays with the campaign just saved', async () => {
      putAside('z-later', 'Later Company');
      await show();
      expect(filled()).toEqual(['Grey Death Legion: Save to Server']);
      expect(screen.getByTestId('campaign-adopt-z-later')).toBeEnabled();
      // Only of the open campaign is it known that nobody shares it.
      expect(
        screen.getByTestId('campaign-legacy-z-later'),
      ).not.toHaveTextContent('Single-player');
      serve({ 'z-later': 'Later Company' });
      await press('z-later');
      expect(filled()).toEqual(['Later Company: Open']);
      expect(screen.getByTestId(`campaign-adopt-${LEGACY_ID}`)).toBeEnabled();
    });

    it('is New Campaign again once the server refused the save for good', async () => {
      await show();
      mockSaveFailure.saveRefusal = {
        code: 'CAMPAIGN_LIFECYCLE_RULES_UNREADABLE',
        message: 'Update MekStation to continue.',
      };
      mockAdoptLegacyCampaign.mockResolvedValueOnce(false);
      await press(LEGACY_ID);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Update MekStation to continue.',
      );
      expect(filled()).toEqual(['Page: New Campaign']);
    });

    it('is Try Again while the list could not be read', async () => {
      putAside('z-later', 'Later Company');
      await show();
      serve({}, false);
      await press(LEGACY_ID);
      expect(screen.getByTestId('campaign-adopt-z-later')).toBeEnabled();
      expect(filled()).toEqual(['Page: Try Again']);
      // The panel has the filled button while a campaign is to be removed.
      fireEvent.click(screen.getByTestId('campaign-coop-entry'));
      expect(filled()).toEqual([]);
    });

    it('leaves the page to the removal of an unfinished campaign', async () => {
      await show();
      expect(filled()).toEqual(['Grey Death Legion: Save to Server']);
      fireEvent.click(screen.getByTestId('campaign-coop-entry'));
      expect(filled()).toEqual([]);
      expect(screen.getByTestId(`campaign-adopt-${LEGACY_ID}`)).toBeEnabled();
      expect(screen.getByTestId('create-campaign-btn')).toBeEnabled();
    });
  });

  it('waits for the first list before saying there are no campaigns', async () => {
    let finish!: (value: Partial<Response>) => void;
    global.fetch = jest.fn().mockReturnValue(
      new Promise<Partial<Response>>((resolve) => {
        finish = resolve;
      }),
    );
    render(<CampaignsListPage />);
    expect(screen.queryByTestId('campaigns-empty-state')).toBeNull();
    expect(screen.getByText('Loading campaigns…')).toBeVisible();
    // Only the list waits. What is begun beside it is not lost when it comes.
    const beside = screen.getByTestId('campaign-coop-entry');
    fireEvent.click(screen.getByTestId('create-campaign-btn'));
    expect(mockRouterPush).toHaveBeenCalledWith('/gameplay/campaigns/create');
    await act(async () =>
      finish({ ok: true, json: async () => [], headers: new Headers() }),
    );
    expect(screen.getByTestId('campaigns-empty-state')).toBeVisible();
    expect(screen.getByTestId('campaign-coop-entry')).toBe(beside);
    expect(screen.getAllByTestId('create-campaign-btn')).toHaveLength(1);
    // Nothing to select, and the focus stays where it was.
    expect(screen.queryByText(/^Select a campaign/)).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('puts a failed list first and leads on from it', async () => {
    let finish!: (value: Partial<Response>) => void;
    const answer = () =>
      new Promise<Partial<Response>>((resolve) => {
        finish = resolve;
      });
    global.fetch = jest
      .fn()
      // Cut off or not JSON at all: a browser's own words are not shown.
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
        headers: new Headers(),
      })
      .mockImplementation(answer);
    render(<CampaignsListPage />);
    const failure = await screen.findByTestId('campaigns-list-error');
    expect(failure).toHaveTextContent(
      /^Campaigns Could Not Be LoadedThe server did not send the list\. Check that MekStation is running, then try again\.This did not change or delete any campaign\./,
    );
    expect(screen.queryByText(/^Select a campaign/)).toBeNull();
    const again = within(failure).getByRole('button', { name: 'Try Again' });
    const start = () => screen.getByTestId('create-campaign-btn');
    const follows = (first: Element, second: Element) =>
      !!(
        first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    expect(follows(failure, start())).toBe(true);

    // It shows that it asks, and has the focus again when that failed too.
    fireEvent.click(again);
    expect(again).toBeDisabled();
    await act(async () =>
      finish({ ok: false, status: 500, json: async () => ({}) }),
    );
    expect(again).toBeEnabled();
    expect(again).toHaveFocus();

    // Once the list is there, the focus is where the list begins.
    fireEvent.click(again);
    await act(async () =>
      finish({
        ok: true,
        json: async () => [
          {
            id: 'listed',
            name: 'Listed Company',
            factionId: 'mercenary',
            currentDate: '3025-06-02T00:00:00.000Z',
          },
        ],
        headers: new Headers(),
      }),
    );
    expect(start()).toHaveFocus();
    expect(follows(start(), screen.getByTestId('campaign-card-listed'))).toBe(
      true,
    );
  });

  it('does not label a campaign created this session as legacy', async () => {
    // Store-only for the same reason, but it has no prior history to
    // import - offering adoption would divert a brand-new campaign away
    // from its ordinary create.
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = null;

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId(`campaign-card-${LEGACY_ID}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId(`campaign-legacy-${LEGACY_ID}`),
    ).not.toBeInTheDocument();
  });

  describe('with a campaign left in this browser before the server had it', () => {
    beforeEach(() => {
      const {
        forces: _forces,
        missions: _missions,
        ...copy
      } = browserCampaign();
      localStorage.setItem(
        `unsaved-campaign-${LEGACY_ID}`,
        JSON.stringify({
          window: 'one',
          campaign: JSON.stringify({ state: { campaign: copy } }),
          roster: null,
        }),
      );
      localStorage.setItem('unsaved-campaign-broken', '{"campaign":"{"}');
      mockLoadCampaign.mockImplementation(async (id) => {
        const previous = mockCampaignStoreState.campaign;
        mockCampaignStoreState.campaign = { ...browserCampaign(), id };
        noteOpenCampaign(mockCampaignStoreState, { campaign: previous });
        return false;
      });
    });
    afterEach(() => {
      localStorage.clear();
      mockLoadCampaign.mockImplementation(async () => true);
    });

    it('keeps the list usable when another browser copy has an unreadable name', async () => {
      const key = 'unsaved-campaign-damaged';
      const campaign = {
        ...browserCampaign(),
        id: 'damaged',
        name: { old: 'Name' },
      };
      const copy = JSON.stringify({
        window: 'one',
        campaign: JSON.stringify({ state: { campaign } }),
        roster: null,
      });
      localStorage.setItem(key, copy);
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(
        await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`),
      ).toBeEnabled();
      expect(screen.queryByTestId('campaign-adopt-damaged')).toBeNull();
      expect(localStorage.getItem(key)).toBe(copy);
    });

    it('lists it, and opens it before it is adopted', async () => {
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(
        await screen.findByTestId(`campaign-card-${LEGACY_ID}`),
      ).toHaveTextContent('Grey Death Legion');

      fireEvent.click(screen.getByTestId(`campaign-adopt-${LEGACY_ID}`));
      await waitFor(() =>
        expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1),
      );
      expect(mockLoadCampaign).toHaveBeenCalledWith(LEGACY_ID);
    });

    it('keeps every card in its place while another one is adopted', async () => {
      const aside = (id: string) => {
        const { forces: _f, missions: _m, ...copy } = browserCampaign();
        localStorage.setItem(
          `unsaved-campaign-${id}`,
          JSON.stringify({
            window: 'one',
            campaign: JSON.stringify({ state: { campaign: { ...copy, id } } }),
            roster: null,
          }),
        );
      };
      localStorage.clear();
      ['b', 'c'].forEach(aside);
      const open = (id: string) => {
        mockCampaignStoreState.campaign = { ...browserCampaign(), id };
        mockCampaignStoreState.rehydratedCampaignId = id;
      };
      open('a');
      mockLoadCampaign.mockImplementation(async (id) => {
        const previous = mockCampaignStoreState.campaign;
        aside('a');
        localStorage.removeItem(`unsaved-campaign-${id}`);
        open(id);
        noteOpenCampaign(mockCampaignStoreState, { campaign: previous });
        return false;
      });
      mockAdoptLegacyCampaign.mockReturnValueOnce(new Promise(() => undefined));
      const shown = () =>
        screen
          .getAllByTestId(/^campaign-card-/)
          .map((card) => card.dataset.testid?.slice('campaign-card-'.length));

      const page = render(<CampaignsListPage />);
      await screen.findByTestId('campaign-card-c');
      expect(shown()).toEqual(['a', 'b', 'c']);
      fireEvent.click(screen.getByTestId('campaign-adopt-c'));
      await waitFor(() => expect(mockAdoptLegacyCampaign).toHaveBeenCalled());
      page.rerender(<CampaignsListPage />);
      expect(shown()).toEqual(['a', 'b', 'c']);
    });

    it.each([false, true])(
      'ignores the old read of a save after a different campaign opened (came back: %s)',
      async (cameBack) => {
        let finish!: (loaded: boolean) => void;
        mockLoadCampaign.mockReturnValueOnce(
          new Promise<boolean>((resolve) => {
            finish = resolve;
          }),
        );
        render(<CampaignsListPage />);
        fireEvent.click(
          await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`),
        );
        expect(mockLoadCampaign).toHaveBeenCalledWith(LEGACY_ID);
        const other = { ...browserCampaign(), id: 'other' };
        mockCampaignStoreState.campaign = other;
        noteOpenCampaign({ campaign: other }, { campaign: null });
        if (cameBack) {
          mockCampaignStoreState.campaign = browserCampaign();
          noteOpenCampaign(mockCampaignStoreState, { campaign: other });
        }
        await act(async () => finish(false));
        expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
        expect(mockToast).not.toHaveBeenCalled();
      },
    );

    it('adopts no other campaign when it cannot be opened', async () => {
      mockLoadCampaign.mockImplementation(async () => false);
      mockSaveFailure.errorMessage = 'Failed to fetch';
      await act(async () => {
        render(<CampaignsListPage />);
      });
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
      expect(mockLoadCampaign).toHaveBeenCalledTimes(1);
      expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
      const card = screen.getByTestId(`campaign-card-${LEGACY_ID}`);
      expect(within(card).getByRole('alert')).toHaveTextContent(
        'Could not open this campaign. Use Save to Server again.',
      );
      expect(mockToast).not.toHaveBeenCalled();
    });

    it('does not try to adopt a campaign that the read found on the server', async () => {
      mockLoadCampaign.mockImplementation(async () => {
        mockCampaignStoreState.campaign = browserCampaign();
        return true;
      });
      render(<CampaignsListPage />);
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
      expect(mockLoadCampaign).toHaveBeenCalledWith(LEGACY_ID);
      expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
      expect(mockToast).not.toHaveBeenCalled();
    });

    it('leaves it out once the server lists it', async () => {
      (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
        async () => ({
          ok: true,
          json: async () => [
            {
              id: LEGACY_ID,
              name: 'On the server',
              factionId: 'mercenary',
              currentDate: '3025-06-01T00:00:00.000Z',
            },
          ],
          headers: { get: () => null },
        }),
      );
      await act(async () => {
        render(<CampaignsListPage />);
      });
      expect(
        await screen.findByTestId(`campaign-card-${LEGACY_ID}`),
      ).toHaveTextContent('On the server');
      expect(screen.queryByText('Grey Death Legion')).toBeNull();
    });
  });

  it('keeps a missing answer and a refusal beside the right button', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    mockSaveFailure.errorMessage = 'MekStation did not answer';
    await act(async () => {
      render(<CampaignsListPage />);
    });
    const adopt = async () => {
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
    };
    mockAdoptLegacyCampaign.mockResolvedValueOnce(false);
    await adopt();
    const card = screen.getByTestId(`campaign-card-${LEGACY_ID}`);
    expect(within(card).getByRole('status')).toHaveTextContent(
      'MekStation did not answer. Use Save to Server again.',
    );
    expect(within(card).getByRole('button')).toBeEnabled();
    mockSaveFailure.saveRefusal = {
      code: 'CAMPAIGN_LIFECYCLE_RULES_UNREADABLE',
      message: 'Update MekStation to continue.',
    };
    mockAdoptLegacyCampaign.mockResolvedValueOnce(false);
    await adopt();
    expect(within(card).getByRole('alert')).toHaveTextContent(
      'Update MekStation to continue.',
    );
    expect(within(card).getByRole('button')).toBeDisabled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('confirms the server lists the campaign after a lost adoption answer', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    mockAdoptLegacyCampaign.mockResolvedValueOnce(false);
    mockSaveFailure.errorMessage = 'MekStation did not answer';
    const other = { ...browserCampaign(), id: 'other', name: 'Other Company' };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [other],
      headers: new Headers(),
    });
    render(<CampaignsListPage />);
    const adopt = await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`);
    const names = () =>
      screen.getAllByRole('link').map((link) => link.textContent);
    const before = names();
    expect(before).toEqual(
      expect.arrayContaining([other.name, browserCampaign().name]),
    );
    let finish!: (value: Partial<Response>) => void;
    global.fetch = jest.fn().mockReturnValue(
      new Promise<Partial<Response>>((resolve) => {
        finish = resolve;
      }),
    );
    await act(async () => {
      fireEvent.click(adopt);
    });
    expect(adopt).toBeDisabled();
    expect(screen.queryByText(/Use Save to Server again/)).toBeNull();
    fireEvent.click(adopt);
    expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1);
    await act(async () =>
      finish({
        ok: true,
        json: async () => [browserCampaign(), other],
        headers: new Headers(),
      }),
    );
    const card = await screen.findByTestId(`campaign-card-${LEGACY_ID}`);
    expect(
      await within(card).findByText('This campaign is on the server.'),
    ).toBeVisible();
    // The answer was lost: another browser's copy may be the one listed.
    expect(card).not.toHaveTextContent('Saved to the server');
    expect(names()).toEqual(before);
    expect(adopt).not.toBeInTheDocument();
    expect(card).not.toHaveTextContent('Use Save to Server again');
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('waits for one adoption and never reports an error from a later visit', async () => {
    const original = browserCampaign();
    mockCampaignStoreState.campaign = original;
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    let finish!: (adopted: boolean) => void;
    mockAdoptLegacyCampaign.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
    );
    render(<CampaignsListPage />);
    const button = await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Saving');
    fireEvent.click(button);
    expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1);
    expect(mockRouterPush).not.toHaveBeenCalled();
    const other = { id: 'another-campaign' };
    noteOpenCampaign({ campaign: other }, { campaign: original });
    noteOpenCampaign({ campaign: original }, { campaign: other });
    mockSaveFailure.errorMessage = 'An error from a different visit';
    await act(async () => finish(false));
    expect(button).toBeEnabled();
    expect(mockToast).not.toHaveBeenCalled();
    expect(screen.queryByText(/An error from a different visit/)).toBeNull();
  });

  it('adopts without also navigating into the campaign', async () => {
    mockCampaignStoreState.campaign = browserCampaign();
    mockCampaignStoreState.rehydratedCampaignId = LEGACY_ID;
    await act(async () => {
      render(<CampaignsListPage />);
    });

    fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));

    await waitFor(() => {
      expect(mockAdoptLegacyCampaign).toHaveBeenCalledTimes(1);
    });
    // The card navigates; the button inside it must not, or adopting
    // would always throw the player into the campaign as a side effect.
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});
