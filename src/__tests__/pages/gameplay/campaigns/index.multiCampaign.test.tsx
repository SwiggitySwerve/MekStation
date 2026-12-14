/** @spec openspec/specs/campaign-authority/spec.md */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';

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
  createCampaign: jest.Mock;
  createGuestMirrorCampaign: jest.Mock;
  getCampaign: jest.Mock;
} = {
  campaign: null,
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
jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => ({
  hasUnsettledCampaignPersistence: () => false,
  useCampaignPersistenceStore: {
    getState: () => ({ loadCampaign: mockLoadCampaign }),
  },
}));

import CampaignsListPage from '@/pages/gameplay/campaigns/index';

/** D2: the list projection surfaces the stored authority fact. */
const TEST_HOST_INSTANCE_ID = 'host-instance-test';

describe('CampaignsListPage multi-campaign backend list', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
    mockLoadCampaign.mockClear();
    mockCampaignStoreState.campaign = null;
  });

  it('opens a server-owned solo campaign without replacing a local roster', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: 'solo-lance',
          name: 'Storm Lance',
          factionId: 'mercenary',
          currentDate: '3025-02-01T00:00:00.000Z',
          balance: 4500,
          updatedAt: '2026-12-14T12:00:00.000Z',
          instanceId: TEST_HOST_INSTANCE_ID,
          authority: { role: 'source' },
          solo: { personnel: 6, forces: 2, missions: 3 },
        },
      ],
    });
    await act(async () => {
      render(<CampaignsListPage />);
    });
    const card = await screen.findByTestId('campaign-card-solo-lance');
    expect(card).toHaveTextContent('6 Personnel');
    expect(card).toHaveTextContent('2 Forces');
    expect(card).toHaveTextContent('3 Missions');
    fireEvent.click(card);
    expect(mockRouterPush).toHaveBeenCalledWith(
      '/gameplay/campaigns/solo-lance/operations',
    );
    expect(mockLoadCampaign).not.toHaveBeenCalled();
  });

  it('renders multiple campaign summaries from GET /api/campaigns and switches by id', async () => {
    const campaigns: ICampaignSummary[] = [
      {
        id: 'campaign-alpha',
        name: 'Alpha Lance',
        factionId: 'mercenary',
        currentDate: '3025-01-01T00:00:00.000Z',
        balance: 1000000,
        updatedAt: '2026-06-21T12:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
      {
        id: 'campaign-bravo',
        name: 'Bravo Lance',
        factionId: 'davion',
        currentDate: '3025-02-01T00:00:00.000Z',
        balance: 2500000,
        updatedAt: '2026-06-21T13:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
    ];
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async (url: string) => {
        expect(url).toBe('/api/campaigns');
        return {
          ok: true,
          json: async () => campaigns,
        };
      },
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-alpha'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('campaign-card-campaign-bravo'),
    ).toBeInTheDocument();
    expect(screen.getByText('Alpha Lance')).toBeInTheDocument();
    expect(screen.getByText('Bravo Lance')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('campaign-card-campaign-bravo'));

    await waitFor(() => {
      expect(mockLoadCampaign).toHaveBeenCalledWith('campaign-bravo');
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/campaign-bravo',
      );
    });
  });

  it('merges non-empty server summaries with a store-only campaign', async () => {
    const campaigns: ICampaignSummary[] = [
      {
        id: 'campaign-alpha',
        name: 'Alpha Lance',
        factionId: 'mercenary',
        currentDate: '3025-01-01T00:00:00.000Z',
        balance: 1000000,
        updatedAt: '2026-06-21T12:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
      {
        id: 'campaign-bravo',
        name: 'Bravo Lance',
        factionId: 'davion',
        currentDate: '3025-02-01T00:00:00.000Z',
        balance: 2500000,
        updatedAt: '2026-06-21T13:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
    ];
    mockCampaignStoreState.campaign = {
      id: 'campaign-local',
      name: 'Local Command',
      factionId: 'kurita',
      currentDate: new Date('3025-03-01T00:00:00.000Z'),
      forces: new Map(),
      missions: new Map(),
    };
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async () => ({
        ok: true,
        json: async () => campaigns,
      }),
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-alpha'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('campaign-card-campaign-bravo'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('campaign-card-campaign-local'),
    ).toBeInTheDocument();
  });

  it('uses the server summary exactly once when it has the active campaign id', async () => {
    const campaigns: ICampaignSummary[] = [
      {
        id: 'campaign-alpha',
        name: 'Server Alpha',
        factionId: 'mercenary',
        currentDate: '3025-01-01T00:00:00.000Z',
        balance: 1000000,
        updatedAt: '2026-06-21T12:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
    ];
    mockCampaignStoreState.campaign = {
      id: 'campaign-alpha',
      name: 'Store Alpha',
      factionId: 'kurita',
      currentDate: new Date('3025-03-01T00:00:00.000Z'),
      forces: new Map(),
      missions: new Map(),
    };
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async () => ({
        ok: true,
        json: async () => campaigns,
      }),
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-alpha'),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId('campaign-card-campaign-alpha')).toHaveLength(
      1,
    );
    expect(screen.getByText('Server Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Store Alpha')).not.toBeInTheDocument();
  });

  it('renders the store campaign when the server database is empty', async () => {
    mockCampaignStoreState.campaign = {
      id: 'campaign-local',
      name: 'Local Command',
      factionId: 'kurita',
      currentDate: new Date('3025-03-01T00:00:00.000Z'),
      forces: new Map(),
      missions: new Map(),
    };
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async () => ({
        ok: true,
        json: async () => [],
      }),
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-local'),
    ).toBeInTheDocument();
  });

  it('surfaces a list-failure error state instead of the empty state, and retry refetches', async () => {
    const campaigns: ICampaignSummary[] = [
      {
        id: 'campaign-recovered',
        name: 'Recovered Command',
        factionId: 'kurita',
        currentDate: '3025-03-01T00:00:00.000Z',
        balance: 2500000,
        updatedAt: '3025-03-01T00:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
    ];
    let call = 0;
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async () => {
        call += 1;
        if (call === 1) {
          return { ok: false, status: 500, json: async () => ({}) };
        }
        return { ok: true, json: async () => campaigns };
      },
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaigns-list-error'),
    ).toBeInTheDocument();
    expect(screen.getByText(/server responded 500/)).toBeInTheDocument();
    expect(
      screen.queryByTestId('campaigns-empty-state'),
    ).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-recovered'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('campaigns-list-error'),
    ).not.toBeInTheDocument();
  });

  it('keeps the store campaign card with the refresh warning when the list fetch fails', async () => {
    mockCampaignStoreState.campaign = {
      id: 'campaign-local',
      name: 'Local Command',
      factionId: 'kurita',
      currentDate: new Date('3025-03-01T00:00:00.000Z'),
      forces: new Map(),
      missions: new Map(),
    };
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async () => {
        throw new Error('network down');
      },
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-local'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Stored campaign list could not refresh/),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('campaigns-list-error'),
    ).not.toBeInTheDocument();
  });

  it('shows skipped campaign ids from the list-omissions header next to healthy cards', async () => {
    const campaigns: ICampaignSummary[] = [
      {
        id: 'campaign-alpha',
        name: 'Alpha Lance',
        factionId: 'mercenary',
        currentDate: '3025-01-01T00:00:00.000Z',
        balance: 1000000,
        updatedAt: '2026-06-21T12:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
      {
        id: 'campaign-bravo',
        name: 'Bravo Lance',
        factionId: 'davion',
        currentDate: '3025-02-01T00:00:00.000Z',
        balance: 2500000,
        updatedAt: '2026-06-21T13:00:00.000Z',
        instanceId: TEST_HOST_INSTANCE_ID,
        authority: { role: 'source' },
      },
    ];
    const omissionsHeader = encodeCampaignListOmissions([
      { id: 'ghost-camp', reason: 'corrupt' },
    ]);
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(
      async () => ({
        ok: true,
        json: async () => campaigns,
        headers: {
          get: (name: string) =>
            name === CAMPAIGN_LIST_OMISSIONS_HEADER ? omissionsHeader : null,
        },
      }),
    );

    await act(async () => {
      render(<CampaignsListPage />);
    });

    expect(
      await screen.findByTestId('campaigns-list-omissions'),
    ).toBeInTheDocument();
    expect(screen.getByText(/ghost-camp/)).toBeInTheDocument();
    expect(screen.getByText(/unreadable record/)).toBeInTheDocument();
    expect(
      screen.getByTestId('campaign-card-campaign-alpha'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('campaign-card-campaign-bravo'),
    ).toBeInTheDocument();
    expect(screen.queryByText('LEAK-OMISSION-PAYLOAD')).not.toBeInTheDocument();
  });
});
