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
      screen.getByRole('heading', { name: 'Could Not Load the Campaign' });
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
    expect(screen.queryByText('Could Not Load the Campaign')).toBeNull();
    expect(screen.queryByText('Campaign Not Found')).toBeNull();
    if (Page === CampaignDashboardPage) {
      expect(screen.getByTestId('command-loading')).toHaveTextContent(
        'Loading campaign...',
      );
      expect(screen.getByRole('status')).toBeVisible();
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
      name: 'Could Not Load the Campaign',
    });
    const alert = screen.getByRole('status');
    expect(alert).toHaveTextContent(
      /^Couldn’t read the save from the server\. Trying again every few seconds\.Try Again$/,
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
    expect(screen.queryByText('Could Not Load the Campaign')).toBeNull();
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
    expect(screen.queryByText('Could Not Load the Campaign')).toBeNull();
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
    expect(screen.queryByText('Could Not Load the Campaign')).toBeNull();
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
