import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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
  readonly finances: { readonly balance: { readonly amount: number } };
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
  useCampaignPersistenceStore: Object.assign(() => null, {
    getState: () => ({ loadCampaign: mockLoadCampaign }),
  }),
}));

import CampaignsListPage from '@/pages/gameplay/campaigns/index';
import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';

/** D2: the list projection surfaces the stored authority fact. */
const TEST_HOST_INSTANCE_ID = 'host-instance-test';

function localCampaign(): MockCampaign {
  return {
    id: 'campaign-local',
    name: 'Local Command',
    factionId: 'kurita',
    currentDate: new Date('3025-03-01T00:00:00.000Z'),
    forces: new Map(),
    missions: new Map(),
    finances: { balance: { amount: 750_000 } },
  };
}

/** Two source campaigns on this server, Alpha Lance and Bravo Lance. */
function summaryPair(): ICampaignSummary[] {
  return [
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
}

describe('CampaignsListPage multi-campaign backend list', () => {
  beforeEach(() => {
    useCampaignDamageStore.setState({ damaged: {} });
    mockRouterPush.mockReset();
    mockLoadCampaign.mockClear();
    mockCampaignStoreState.campaign = null;
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('marks only known read-only cards and offers a keyboard action without extra reads', async () => {
    noteCampaignBlocked('restricted');
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () =>
        ['restricted', 'ordinary'].map((id) => ({
          id,
          name: id,
          factionId: 'mercenary',
          currentDate: '3025-02-01',
        })),
    });
    render(<CampaignsListPage />);
    const restricted = await screen.findByTestId('campaign-card-restricted');
    expect(restricted).toHaveTextContent('Read Only');
    expect(screen.getByTestId('campaign-card-ordinary')).not.toHaveTextContent(
      'Read Only',
    );
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(
      within(restricted).getByRole('link', { name: 'restricted' }),
    );
    await waitFor(() =>
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/gameplay/campaigns/restricted',
      ),
    );
    expect(mockLoadCampaign).toHaveBeenCalledTimes(1);
  });

  it.each(['second selection', 'leaving the list'])(
    'ignores an earlier campaign card after %s',
    async (how) => {
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => summaryPair(),
      });
      let resolve!: (opened: boolean) => void;
      mockLoadCampaign.mockReturnValueOnce(
        new Promise<boolean>((done) => {
          resolve = done;
        }),
      );
      const list = render(<CampaignsListPage />);
      fireEvent.click(
        await screen.findByTestId('campaign-card-campaign-alpha'),
      );
      expect(mockLoadCampaign).toHaveBeenCalledWith('campaign-alpha');
      if (how === 'second selection') {
        await act(async () => {
          fireEvent.click(screen.getByTestId('campaign-card-campaign-bravo'));
        });
        expect(mockRouterPush).toHaveBeenCalledWith(
          '/gameplay/campaigns/campaign-bravo',
        );
      } else list.unmount();
      await act(async () => resolve(false));
      expect(mockRouterPush).not.toHaveBeenCalledWith(
        '/gameplay/campaigns/campaign-alpha',
      );
    },
  );

  it.each([
    ['reads the open campaign again for', { unsaved: true }, 1],
    ['does not read it again without', { unsaved: false }, 0],
  ] as const)(
    '%s edits another window left of it',
    async (_name, copy, reads) => {
      localStorage.setItem(
        'open-campaign-writer',
        JSON.stringify({
          window: 'another',
          stamp: 'one',
          campaignId: 'campaign-alpha',
          rosterWindow: 'another',
          ...copy,
        }),
      );
      mockCampaignStoreState.campaign = {
        ...localCampaign(),
        id: 'campaign-alpha',
      };
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => summaryPair(),
      });
      render(<CampaignsListPage />);
      fireEvent.click(
        await screen.findByTestId('campaign-card-campaign-alpha'),
      );
      await waitFor(() =>
        expect(mockRouterPush).toHaveBeenCalledWith(
          '/gameplay/campaigns/campaign-alpha',
        ),
      );
      expect(mockLoadCampaign).toHaveBeenCalledTimes(reads);
      localStorage.clear();
    },
  );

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

  it('uses singular and plural count labels on campaign cards', async () => {
    const summary = (
      id: string,
      solo: { personnel: number; forces: number; missions: number },
    ) => ({
      id,
      name: id,
      factionId: 'mercenary',
      currentDate: '3025-02-01T00:00:00.000Z',
      updatedAt: '2026-12-14T12:00:00.000Z',
      instanceId: TEST_HOST_INSTANCE_ID,
      authority: { role: 'source' },
      solo,
    });
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        summary('one-each', { personnel: 1, forces: 1, missions: 1 }),
        summary('none-yet', { personnel: 0, forces: 0, missions: 0 }),
      ],
    });
    await act(async () => {
      render(<CampaignsListPage />);
    });
    const single = await screen.findByTestId('campaign-card-one-each');
    for (const label of ['1 Personnel', '1 Force', '1 Mission'])
      expect(within(single).getByText(label)).toBeInTheDocument();
    expect(single).not.toHaveTextContent(/1 Forces|1 Missions/);
    const empty = screen.getByTestId('campaign-card-none-yet');
    for (const label of ['0 Personnel', '0 Forces', '0 Missions'])
      expect(within(empty).getByText(label)).toBeInTheDocument();
  });

  it('renders multiple campaign summaries from GET /api/campaigns and switches by id', async () => {
    const campaigns = summaryPair();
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
    const campaigns = summaryPair();
    mockCampaignStoreState.campaign = localCampaign();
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
      finances: { balance: { amount: 750_000 } },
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
    expect(
      screen.getByText(
        'The server did not send the list. Check that MekStation is running, then try again.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('campaigns-empty-state'),
    ).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    });

    expect(
      await screen.findByTestId('campaign-card-campaign-recovered'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('campaigns-list-error'),
    ).not.toBeInTheDocument();
  });

  it('explains which campaign remains available if the server list is unavailable', async () => {
    mockCampaignStoreState.campaign = localCampaign();
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Unavailable' }),
    });
    render(<CampaignsListPage />);
    await screen.findByTestId('campaign-card-campaign-local');
    const notice = screen.getByRole('status');
    expect(notice.textContent?.match(/unavailable/gi)).toHaveLength(1);
    expect(notice).toHaveTextContent('Campaigns Could Not Be Loaded');
    expect(notice).toHaveTextContent('Only the open campaign is shown.');
    expect(
      within(notice).getByRole('button', { name: 'Try Again' }),
    ).toBeEnabled();
  });

  it('keeps the store campaign card with the refresh warning when the list fetch fails', async () => {
    mockCampaignStoreState.campaign = localCampaign();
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
      screen.getByText(
        'The server did not send the list. Check that MekStation is running, then try again.',
      ),
    ).toBeInTheDocument();
    const asked = (global.fetch as jest.Mock).mock.calls.length;
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    });
    expect(global.fetch).toHaveBeenCalledTimes(asked + 1);
    expect(
      screen.queryByTestId('campaigns-list-error'),
    ).not.toBeInTheDocument();
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('leads to a damaged campaign by its name, next to healthy cards', async () => {
    const campaigns = summaryPair();
    const omissionsHeader = encodeCampaignListOmissions([
      { id: 'ghost/camp', name: 'Grüne Geister', reason: 'corrupt' },
      { id: 'newer', name: 'Snow Owls', reason: 'corrupt' },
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
    const omitted = screen.getByTestId('campaigns-list-omissions');
    expect(omitted).not.toHaveTextContent(/damage|repair/i);
    expect(within(omitted).getAllByRole('listitem')).toHaveLength(2);
    for (const link of within(omitted).getAllByRole('link')) {
      expect(link).toHaveClass('h-full');
    }
    expect(
      within(omitted).getByRole('link', { name: 'Snow Owls' }),
    ).toHaveTextContent('Check Save');
    expect(screen.getByRole('link', { name: 'Grüne Geister' })).toHaveAttribute(
      'href',
      '/gameplay/campaigns/ghost%2Fcamp',
    );
    expect(
      screen.getByTestId('campaign-card-campaign-alpha'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('campaign-card-campaign-bravo'),
    ).toBeInTheDocument();
  });
});
