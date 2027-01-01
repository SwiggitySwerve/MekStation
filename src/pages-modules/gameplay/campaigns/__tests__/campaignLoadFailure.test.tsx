/**
 * A campaign page whose campaign cannot be read says so and offers Try Again.
 * Only a campaign the server does not have is "not found".
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

import FinancesPage from '@/pages/gameplay/campaigns/[id]/finances';
import ForcesPage from '@/pages/gameplay/campaigns/[id]/forces';
import {
  fakeServer,
  newCampaign,
  openWindow,
  reply,
  rows,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';

import CampaignDashboardPage from '../dashboard/CampaignDashboardPage';

const mockRouter = {
  query: { id: 'c-1' },
  asPath: '/gameplay/campaigns/c-1',
  pathname: '/gameplay/campaigns/[id]',
  isReady: true,
  push: jest.fn(),
  replace: jest.fn(),
  events: { on: jest.fn(), off: jest.fn() },
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual<object>('@/components/shared/Toast'),
  toast: jest.fn(),
}));

const REFUSAL = 'This campaign uses contract rules newer than this copy reads.';

let answer: () => Promise<Response>;
let reads: number;

function answersWith(status: number, body: unknown = {}): void {
  answer = async () =>
    ({ ok: false, status, json: async () => body }) as Response;
}

const settle = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));

describe.each([
  ['dashboard', CampaignDashboardPage],
  ['forces', ForcesPage],
  ['finances', FinancesPage],
])('the campaign %s page', (_name, Page) => {
  const realFetch = global.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    useCampaignDamageStore.setState({ damaged: {} });
    resetCampaignStore();
    useCampaignPersistenceStore.getState().reset();
    reads = 0;
    mockRouter.replace.mockClear();
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      if (/\/api\/campaigns\/c-1(\?|$)/.test(String(input))) reads += 1;
      return answer();
    }) as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    global.fetch = realFetch;
  });

  it('says the campaign could not be loaded, and keeps saying so while it asks again', async () => {
    answersWith(500);
    render(<Page />);
    await settle();

    const failed = () =>
      screen.getByRole('heading', { name: 'Couldn’t Open Campaign' });
    expect(failed()).toBeInTheDocument();
    expect(
      screen.getByText(/MekStation answered with error 500/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Campaign Not Found')).toBeNull();
    expect(reads).toBe(1);

    // The page asks again by itself; the message stays while it waits.
    answer = () => new Promise(() => undefined);
    await settle(5_000);
    expect(reads).toBe(2);
    expect(failed()).toBeInTheDocument();
  });

  it('asks again at once on Try Again, and shows that it is loading', async () => {
    answersWith(500);
    render(<Page />);
    await settle();

    answer = () => new Promise(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await settle();
    expect(reads).toBe(2);
    expect(screen.queryByText('Couldn’t Open Campaign')).toBeNull();
    expect(screen.queryByText('Campaign Not Found')).toBeNull();
    if (Page === CampaignDashboardPage) {
      expect(screen.getByTestId('command-loading')).toHaveTextContent(
        'Checking the server save…',
      );
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Opening Campaign',
      );
      expect(screen.getByRole('status')).toBeVisible();
      expect(screen.queryByTestId('campaign-save-now-btn')).toBeNull();
      expect(
        screen.getByRole('link', { name: 'Back to Campaigns' }),
      ).toHaveAttribute('href', '/gameplay/campaigns');
    } else {
      expect(screen.getByRole('status', { name: 'Loading' })).toBeVisible();
    }
  });

  it('says in plain words that no usable answer came, and keeps the browser error in the details', async () => {
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    render(<Page />);
    await settle();

    const back = screen.getByRole('link', { name: 'Back to Campaigns' });
    const title = screen.getByRole('heading', {
      level: 1,
      name: 'Couldn’t Open Campaign',
    });
    const alert = screen.getByRole('status');
    expect(alert).toHaveClass('!bg-surface-raised/50');
    expect(alert).toHaveTextContent(
      /^Couldn’t check the server save\. This request didn’t change it\. Trying again every few seconds\.Try Again$/,
    );
    const order = [
      back,
      title,
      alert,
      within(alert).getByRole('button', { name: 'Try Again' }),
      screen.getByText('Error Details'),
    ];
    order.slice(1).forEach((element, i) => {
      expect(
        order[i].compareDocumentPosition(element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
    const details = screen.getByRole('group');
    expect(details).not.toHaveAttribute('open');
    expect(details).toHaveTextContent('Failed to fetch');

    // What the player opened stays open while the page asks again.
    fireEvent.click(screen.getByText('Error Details'));
    expect(details).toHaveAttribute('open');
    await settle(5_000);
    expect(reads).toBe(2);
    expect(screen.getByRole('group')).toBe(details);
    expect(details).toHaveAttribute('open');
  });

  it('says not found only when the server does not have the campaign', async () => {
    answersWith(404);
    render(<Page />);
    await settle();

    expect(screen.getAllByText('Campaign Not Found').length).toBeGreaterThan(0);
    expect(screen.queryByText('Couldn’t Open Campaign')).toBeNull();
  });

  function cacheCampaign() {
    const store = useCampaignStore();
    store.getState().createCampaign('Cached Company', 'mercenary');
    store.setState({
      campaign: { ...store.getState().campaign!, id: 'c-1' },
      rehydratedCampaignId: 'c-1',
    });
    useCampaignPersistenceStore.getState().reset();
    return store;
  }

  it('keeps a genuine browser-only campaign open after a missing record answer', async () => {
    const store = cacheCampaign();
    answersWith(404);
    render(<Page />);
    await settle();
    expect(useCampaignPersistenceStore.getState().legacyUnadopted).toBe(true);
    expect(store.getState().campaign?.name).toBe('Cached Company');
    expect(screen.queryByText('Campaign Not Found')).toBeNull();
    expect(screen.queryByTestId('damaged-campaign')).toBeNull();
    if (Page === CampaignDashboardPage)
      expect(screen.getByTestId('advance-day-btn')).toBeEnabled();
    expect(reads).toBe(1);
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('replaces a matching browser cache with recovery after a definitive damaged GET', async () => {
    const store = cacheCampaign();
    answersWith(500, { code: 'CAMPAIGN_DAMAGED' });
    render(<Page />);
    await settle();
    expect(screen.getByTestId('damaged-campaign')).toBeInTheDocument();
    expect(screen.queryByTestId('advance-day-btn')).toBeNull();
    expect(screen.queryByTestId('campaign-save-now-btn')).toBeNull();
    await settle(15000);
    expect(reads).toBe(1);
    expect(store.getState().campaign?.name).toBe('Cached Company');
  });

  it('keeps a known unreadable cache read only when the dashboard reopens before a fresh answer', async () => {
    cacheCampaign();
    answersWith(500, { code: 'CAMPAIGN_DAMAGED' });
    const ui = render(<Page />);
    await settle();
    ui.unmount();
    answer = () => new Promise(() => undefined);
    render(<CampaignDashboardPage />);
    await settle();
    expect(reads).toBe(2);
    expect(screen.queryByTestId('advance-day-btn')).toBeNull();
    expect(screen.queryByTestId('campaign-save-now-btn')).toBeNull();
  });

  it('leads a damaged campaign to its repair and does not ask again', async () => {
    answersWith(500, { error: 'corrupt', code: 'CAMPAIGN_DAMAGED' });
    render(<Page />);
    await settle();

    expect(screen.getByTestId('damaged-campaign')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t Open Campaign')).toBeNull();
    await settle(20_000);
    expect(reads).toBe(1);
  });

  it('leads a Solo campaign to its own page', async () => {
    answersWith(403, { error: 'solo', code: 'SOLO_CAMPAIGN' });
    render(<Page />);
    await settle();

    expect(mockRouter.replace).toHaveBeenCalledWith(
      '/gameplay/campaigns/c-1/operations',
    );
    expect(screen.queryByText('Couldn’t Open Campaign')).toBeNull();
    await settle(20_000);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(reads).toBe(1);
  });

  it('stays when the home door refuses a guest with its own page', async () => {
    // An HTML page: reading it as JSON fails.
    answer = async () =>
      ({
        ok: false,
        status: 403,
        json: async () => JSON.parse('<h1>Not Available Here</h1>') as unknown,
      }) as Response;
    render(<Page />);
    await settle();

    expect(
      screen.getByText(/MekStation answered with error 403/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Trying again/)).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to Campaigns' }),
    ).toBeInTheDocument();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('does not ask again after an answer that asking again cannot change', async () => {
    answersWith(422);
    render(<Page />);
    await settle();

    expect(
      screen.getByText(/MekStation answered with error 422/),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('422');
    expect(screen.queryByText(/Trying again/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
    await settle(20_000);
    expect(reads).toBe(1);
  });

  it.each([408, 429, 503])('keeps trying after a %i', async (status) => {
    answersWith(status);
    render(<Page />);
    await settle();

    expect(screen.getByRole('status')).toHaveTextContent(
      `MekStation answered with error ${status}. Trying again every few seconds.`,
    );
    expect(screen.queryByText('Error Details')).toBeNull();
    await settle(5_000);
    expect(reads).toBe(2);
  });

  it("shows the server's own sentence when this copy is too old to read it", async () => {
    answersWith(426, {
      kind: 'refused',
      code: 'CAMPAIGN_LIFECYCLE_RULES_UNSUPPORTED',
      reason: 'lifecycle-rules-unsupported',
      error: REFUSAL,
    });
    render(<Page />);
    await settle();

    expect(screen.getByText(REFUSAL)).toBeInTheDocument();
    expect(screen.queryByText('Campaign Not Found')).toBeNull();
    await settle(20_000);
    expect(reads).toBe(1);
  });
});

describe('a campaign that the full storage of the browser keeps closed', () => {
  const realFetch = global.fetch;
  let other: string;
  let refused: string | null;

  /** The next page is the one of this campaign. */
  function goTo(id: string) {
    mockRouter.query = { id };
    mockRouter.asPath = `/gameplay/campaigns/${id}`;
  }

  beforeEach(async () => {
    localStorage.clear();
    rows.clear();
    refused = null;
    reads = 0;
    global.fetch = jest.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        if (!String(input).startsWith('/api/campaigns/')) return reply(404, {});
        if (String(input).endsWith(other) && !init?.method) reads += 1;
        return fakeServer(input, init);
      },
    ) as typeof fetch;
    other = await newCampaign('Other Company');
    localStorage.clear();
    useCampaignPersistenceStore.getState().reset();
    goTo(other);
    const setItem = Storage.prototype.setItem;
    jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (refused !== null && key.startsWith(refused))
          throw new DOMException('full', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
    jest.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    jest.restoreAllMocks();
    global.fetch = realFetch;
    goTo('c-1');
  });

  /** This page came back with a campaign that only the browser has. */
  function unsentHere(): string {
    const store = useCampaignStore();
    const id = store.getState().createCampaign('Unsent Company', 'mercenary');
    store.setState({ rehydratedCampaignId: id });
    useCampaignPersistenceStore.getState().reset();
    refused = 'unsaved-campaign-';
    return id;
  }

  const says = (text: string) =>
    expect(screen.getByRole('status')).toHaveTextContent(text);

  function expectNoServerFault() {
    expect(
      screen.getByRole('heading', { name: 'Couldn’t Open Campaign' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/read the save from the server/)).toBeNull();
    expect(screen.queryByText(/Trying again/)).toBeNull();
    expect(screen.queryByText('Error Details')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to Campaigns' }),
    ).toHaveAttribute('href', '/gameplay/campaigns');
  }

  it.each([
    ['dashboard', CampaignDashboardPage],
    ['forces', ForcesPage],
    ['finances', FinancesPage],
  ])(
    'leads from the %s page to the unsaved campaign and does not ask again',
    async (_name, Page) => {
      const unsent = unsentHere();
      const before = { ...localStorage };
      render(<Page />);
      await settle();

      says(
        "Unsent Company has unsaved changes and this browser's storage is full. Open it and save it first.",
      );
      expectNoServerFault();
      expect(
        screen.getByRole('link', { name: 'Open Unsent Company' }),
      ).toHaveAttribute('href', `/gameplay/campaigns/${unsent}`);
      expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
      await settle(20_000);
      expect(reads).toBe(1);
      expect({ ...localStorage }).toEqual(before);
    },
  );

  it('opens the unsaved campaign from there, and the other one once there is room', async () => {
    goTo(other);
    const unsent = unsentHere();
    const ui = render(<CampaignDashboardPage />);
    await settle();
    expectNoServerFault();

    goTo(unsent);
    ui.rerender(<CampaignDashboardPage />);
    await settle();
    expect(
      screen.getByRole('heading', { name: 'Unsent Company' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t Open Campaign')).toBeNull();

    refused = null;
    goTo(other);
    ui.rerender(<CampaignDashboardPage />);
    await settle();
    expect(
      screen.getByRole('heading', { name: 'Other Company' }),
    ).toBeInTheDocument();
    expect(reads).toBe(2);
  });

  /** Another window wrote it after this page had read the browser storage. */
  function unsentElsewhere() {
    const elsewhere = openWindow();
    elsewhere.campaign.getState().createCampaign('Unsent Company', 'mercenary');
    elsewhere.close();
  }

  it('starts the page again on Try Again when it does not have the unsaved campaign', async () => {
    // This page came back with a campaign of its own that is saved.
    const own = await newCampaign('Own Company');
    await useCampaignPersistenceStore.getState().loadCampaign(own);
    useCampaignPersistenceStore.getState().reset();
    unsentElsewhere();
    refused = 'unsaved-campaign-';
    render(<CampaignDashboardPage />);
    await settle();

    says('Unsent Company has unsaved changes');
    expectNoServerFault();
    expect(screen.queryByRole('link', { name: /^Open/ })).toBeNull();
    await settle(20_000);
    expect(reads).toBe(1);

    // jsdom cannot reload. It reports the attempt and stays.
    const { _virtualConsole: jsdom } = window as unknown as {
      _virtualConsole: NodeJS.EventEmitter;
    };
    const listeners = jsdom.listeners('jsdomError') as (() => void)[];
    const reported = jest.fn();
    jsdom.removeAllListeners('jsdomError').on('jsdomError', reported);
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    jsdom.removeAllListeners('jsdomError');
    listeners.forEach((listener) => jsdom.on('jsdomError', listener));
    expect(reported).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/Not implemented: navigation/),
      }),
    );
    expect(reads).toBe(1);
  });

  it('does not lead to its own older copy of a campaign that another window changed', async () => {
    unsentHere();
    refused = null;
    const elsewhere = openWindow();
    elsewhere.rename('Unsent Company');
    elsewhere.close();
    refused = 'unsaved-campaign-';
    render(<CampaignDashboardPage />);
    await settle();

    says('Unsent Company has unsaved changes');
    expect(screen.queryByRole('link', { name: /^Open/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeEnabled();
  });

  it('leads to its own unsaved campaign, also with an older copy of another window beside it', async () => {
    const unsent = unsentHere();
    refused = null;
    const elsewhere = openWindow();
    elsewhere.rename('Unsent Company');
    elsewhere.close();
    useCampaignStore().getState().updateCampaign({ name: 'Unsent Company' });
    expect(localStorage).toHaveProperty([`unsaved-campaign-${unsent}`]);
    refused = 'unsaved-campaign-';
    render(<CampaignDashboardPage />);
    await settle();

    says('Unsent Company has unsaved changes');
    expect(
      screen.getByRole('link', { name: 'Open Unsent Company' }),
    ).toHaveAttribute('href', `/gameplay/campaigns/${unsent}`);
  });

  it('says how to make room when no campaign is in the way, and asks again only on Try Again', async () => {
    unsentElsewhere();
    // The copy fits. The note that it was put aside does not.
    refused = 'open-campaign-writer';
    render(<CampaignDashboardPage />);
    await settle();

    says(
      "Couldn’t open the campaign: this browser's storage is full. Keep this page open and make room: in the Customizer, close units you no longer need and discard their changes. Then try again.",
    );
    expectNoServerFault();
    await settle(20_000);
    expect(reads).toBe(1);

    refused = null;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await settle();
    expect(reads).toBe(2);
    expect(
      screen.getByRole('heading', { name: 'Other Company' }),
    ).toBeInTheDocument();
  });
});
