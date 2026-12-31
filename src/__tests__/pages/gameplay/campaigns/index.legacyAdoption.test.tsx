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
} from '@testing-library/react';
import React from 'react';

import {
  CAMPAIGN_LIST_OMISSIONS_HEADER,
  encodeCampaignListOmissions,
} from '@/lib/campaign/persistence';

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
  CampaignCoopEntryPanel: () => <div data-testid="campaign-coop-entry" />,
}));

interface MockCampaign {
  readonly id: string;
  readonly name: string;
  readonly factionId: string;
  readonly currentDate: Date;
  readonly forces: Map<string, unknown>;
  readonly missions: Map<string, unknown>;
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
    (selector: (state: { pilots: readonly unknown[] }) => unknown) =>
      selector({ pilots: [] }),
    { getState: () => ({ pilots: [] }) },
  ),
}));

const mockLoadCampaign = jest.fn<Promise<boolean>, [string]>(async () => true);
const mockAdoptLegacyCampaign = jest.fn<Promise<boolean>, []>(async () => true);
jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  hasUnsettledCampaignPersistence: () => false,
  useCampaignPersistenceStore: {
    getState: () => ({
      loadCampaign: mockLoadCampaign,
      adoptLegacyCampaign: mockAdoptLegacyCampaign,
    }),
  },
}));

import CampaignsListPage from '@/pages/gameplay/campaigns/index';

const LEGACY_ID = 'campaign-browser-only';

function browserCampaign(): MockCampaign {
  return {
    id: LEGACY_ID,
    name: 'Grey Death Legion',
    factionId: 'mercenary',
    currentDate: new Date('3025-06-01T00:00:00.000Z'),
    forces: new Map(),
    missions: new Map(),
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
    ).toBeInTheDocument();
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
        mockCampaignStoreState.campaign = { ...browserCampaign(), id };
        return false;
      });
    });
    afterEach(() => {
      localStorage.clear();
      mockLoadCampaign.mockImplementation(async () => true);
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

    it('adopts no other campaign when it cannot be opened', async () => {
      mockLoadCampaign.mockImplementation(async () => false);
      await act(async () => {
        render(<CampaignsListPage />);
      });
      fireEvent.click(await screen.findByTestId(`campaign-adopt-${LEGACY_ID}`));
      await act(async () => undefined);
      expect(mockLoadCampaign).toHaveBeenCalledTimes(1);
      expect(mockAdoptLegacyCampaign).not.toHaveBeenCalled();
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
