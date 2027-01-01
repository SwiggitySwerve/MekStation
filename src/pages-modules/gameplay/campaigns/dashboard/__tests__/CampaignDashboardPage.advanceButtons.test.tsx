/**
 * K13 PR3: on the dashboard page the header's Advance Day, Advance Week and
 * Advance Month follow the campaign store's in-flight flag: enabled when
 * idle (each click reaches the page's handler once), disabled while an
 * advance is in flight, enabled again when it settles.
 *
 * Mocks follow CampaignDashboardPage.reactivity.test.tsx; the pieces that
 * matter here (the header, the campaign store, the flag hook) are real. The
 * mission-readiness projector is real too, not mocked: the page reads several
 * fields of its result (K6 added `units`), and a hand-written mock of that
 * shape drifted the first time the page changed.
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const mockHandlers = {
  handleAdvanceDay: jest.fn(),
  handleAdvanceWeek: jest.fn(),
  handleAdvanceMonth: jest.fn(),
};
const mockPush = jest.fn();
let mockRouteCampaignId = 'campaign-alpha';
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockPush,
    pathname: '/gameplay/campaigns/[id]',
    query: { id: mockRouteCampaignId },
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));
jest.mock('@/components/ui', () => ({
  ...jest.requireActual('@/components/ui'),
  PageLayout: ({
    title,
    headerContent,
    children,
  }: {
    title: string;
    headerContent?: React.ReactNode;
    children?: React.ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      {headerContent}
      {children}
    </main>
  ),
  Card: ({ children }: { children?: React.ReactNode }) => (
    <section>{children}</section>
  ),
  EmptyState: ({ title }: { title: string }) => <div>{title}</div>,
  Badge: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => <nav />,
}));
jest.mock('@/components/campaign/coop', () => ({
  CampaignCoopRouteSurfaceConnected: () => null,
  CoopSessionControls: () => null,
}));
jest.mock('@/components/campaign/dashboard/CampaignDashboard', () => ({
  CampaignDashboard: () => <div />,
}));
jest.mock('@/components/campaign/DayReportPanel', () => ({
  DayReportPanel: () => <div />,
}));
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/CampaignSaveStatusCard',
  () => ({ CampaignSaveStatusCard: () => <div /> }),
);
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/DailyBattleAuditFeed',
  () => ({ DailyBattleAuditFeed: () => <div /> }),
);
const mockPendingOutcomes = jest.fn((): { matchId: string }[] => []);
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.hooks',
  () => ({
    useClientReady: () => true,
    useCampaignLaunchHead: () => null,
    usePendingOutcomes: () => mockPendingOutcomes(),
    useDailyBattleAudit: () => [],
    useOutcomeApplyErrors: () => ({}),
    useCampaignDayReports: () => ({
      dayReports: [],
      setDayReports: jest.fn(),
      ...mockHandlers,
    }),
  }),
);
jest.mock('@/stores/campaign/campaignPersistenceWiring', () => ({
  installCampaignPersistenceWiring: jest.fn(),
}));
jest.mock('@/stores/campaign/useCampaignPersistenceStore', () => {
  const persistenceState = {
    campaignId: null as string | null,
    errorMessage: null,
    loadCampaign: jest.fn().mockResolvedValue(true),
    reset: jest.fn(),
    initializeCreatedCampaign: jest.fn(),
    saveCampaign: jest.fn(),
    saveState: 'idle' as const,
    launchConflict: null,
    reportLaunchConflict: jest.fn(),
    clearLaunchConflict: () => undefined,
  };
  return {
    ...jest.requireActual('@/stores/campaign/useCampaignPersistenceStore'),
    coopRecordAuthHeaders: () => ({}),
    stopOpeningAnother: jest.fn(),
    hasUnsettledCampaignPersistence: () => false,
    useCampaignPersistenceStore: Object.assign(
      (selector: (state: typeof persistenceState) => unknown) =>
        selector(persistenceState),
      { getState: () => persistenceState, setState: jest.fn() },
    ),
  };
});
const mockRosterState = {
  units: [],
  pilots: [],
  missionCount: 0,
  createMission: jest.fn(),
  getMissionHistory: () => [],
};
jest.mock('@/stores/campaign/useCampaignRosterStore', () => ({
  useCampaignRosterStore: Object.assign(
    (selector: (state: typeof mockRosterState) => unknown) =>
      selector(mockRosterState),
    { getState: () => mockRosterState },
  ),
}));
let mockCampaignStore: ReturnType<
  typeof import('@/stores/campaign/useCampaignStore').createCampaignStore
>;
jest.mock('@/stores/campaign/useCampaignStore', () => ({
  ...jest.requireActual('@/stores/campaign/useCampaignStore'),
  useCampaignStore: () => mockCampaignStore,
}));

import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { keptCampaigns } from '@/stores/campaign/campaignWindowCopies';
import { createCampaignStore } from '@/stores/campaign/useCampaignStore';

import CampaignDashboardPage from '../CampaignDashboardPage';

const HEADER_BUTTONS = [
  ['advance-day-btn', 'handleAdvanceDay'],
  ['advance-week-btn', 'handleAdvanceWeek'],
  ['advance-month-btn', 'handleAdvanceMonth'],
] as const;

describe('CampaignDashboardPage advance buttons', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    Object.values(mockHandlers).forEach((handler) => handler.mockReset());
    mockPush.mockReset();
    mockPendingOutcomes.mockReturnValue([]);
    mockCampaignStore = createCampaignStore();
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ success: true, data: [] }),
    })) as unknown as typeof fetch;
    act(() => {
      mockCampaignStore.getState().createCampaign('Alpha Lance', 'mercenary');
    });
    mockRouteCampaignId =
      mockCampaignStore.getState().campaign?.id ?? 'campaign-alpha';
  });

  afterEach(() => {
    useCampaignDamageStore.setState({ damaged: {} });
    global.fetch = originalFetch;
  });

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it('disables both wreck decisions and removes normal controls when a campaign becomes read only', async () => {
    const live = mockCampaignStore.getState().campaign!;
    mockCampaignStore.setState({
      campaign: {
        ...live,
        battleLossOffers: [
          {
            contractId: 'mission',
            unitId: 'unit-a',
            unitName: 'Locust',
            amount: 1700,
            matchId: 'lost',
          },
        ],
        unitCombatStates: {
          'unit-a': {
            unitId: 'unit-a',
            heatEnd: 0,
            ammoRemaining: {},
            combatReady: false,
            lastCombatOutcomeId: 'lost',
            lastUpdated: null,
            destroyedLocations: ['CT'],
            currentStructurePerLocation: { CT: 0 },
            currentArmorPerLocation: { CT: 0 },
            destroyedComponents: [],
            wreckRecovered: true,
          },
        },
      },
    });
    await act(async () => {
      render(<CampaignDashboardPage />);
    });
    expect(screen.getByText('Take the Money')).toBeEnabled();
    act(() => noteCampaignBlocked(live.id));
    expect(screen.getByText('Take the Money')).toBeDisabled();
    expect(screen.getByText('Keep the Wreck')).toBeDisabled();
    expect(screen.queryByTestId('advance-day-btn')).toBeNull();
    expect(screen.queryByTestId('generate-mission-btn')).toBeNull();
    expect(screen.queryByTestId('delete-campaign-btn')).toBeNull();
  });

  it('keeps one delete request in flight and shows a refusal inside the confirmation', async () => {
    render(<CampaignDashboardPage />);
    await userEvent.click(screen.getByTestId('delete-campaign-btn'));
    let refuse!: (reply: Partial<Response>) => void;
    const request = new Promise<Partial<Response>>((resolve) => {
      refuse = resolve;
    });
    (global.fetch as jest.Mock).mockReturnValueOnce(request);
    const confirm = screen.getByTestId('confirm-delete-btn');
    await userEvent.click(confirm);
    await userEvent.click(confirm);
    expect(
      (global.fetch as jest.Mock).mock.calls.filter(
        ([, options]) => options?.method === 'DELETE',
      ),
    ).toHaveLength(1);
    expect(confirm).toBeDisabled();
    expect(screen.getByTestId('cancel-delete-btn')).toBeDisabled();
    await act(async () =>
      refuse({ ok: false, status: 503, json: async () => ({}) }),
    );
    expect(screen.getByTestId('delete-confirm-dialog')).toHaveTextContent(
      /Campaign could not be deleted: .*503/,
    );
    expect(confirm).toBeEnabled();
    expect(mockCampaignStore.getState().campaign?.name).toBe('Alpha Lance');
    await userEvent.click(screen.getByTestId('cancel-delete-btn'));
    await userEvent.click(screen.getByTestId('delete-campaign-btn'));
    expect(screen.queryByText(/Campaign could not be deleted/)).toBeNull();
    await userEvent.click(screen.getByTestId('confirm-delete-btn'));
    expect(mockCampaignStore.getState().campaign).toBeNull();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/gameplay/campaigns');
  });

  it('retires a deleted copy without navigating from a later visit to the same campaign', async () => {
    const ui = render(<CampaignDashboardPage />);
    await userEvent.click(screen.getByTestId('delete-campaign-btn'));
    let finish!: (reply: Partial<Response>) => void;
    const deleted = new Promise<Partial<Response>>((resolve) => {
      finish = resolve;
    });
    (global.fetch as jest.Mock).mockReturnValueOnce(deleted);
    await userEvent.click(screen.getByTestId('confirm-delete-btn'));
    ui.unmount();
    render(<CampaignDashboardPage />);
    expect(screen.queryByTestId('delete-confirm-dialog')).toBeNull();
    await act(async () => finish({ ok: true }));
    expect(mockCampaignStore.getState().campaign).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('does not navigate or clear the next campaign when the previous deletion completes, and keeps no copy of the deleted one', async () => {
    const { id } = mockCampaignStore.getState().campaign!;
    act(() =>
      mockCampaignStore.setState({
        cachedCampaignKey: { instanceId: 'host-a', revision: 1 },
        pendingWrite: { campaignId: id, baseVersion: 1, editSeq: 1 },
      }),
    );
    const ui = render(<CampaignDashboardPage />);
    await userEvent.click(screen.getByTestId('delete-campaign-btn'));
    const confirmation = screen.getByTestId('delete-confirm-dialog');
    expect(confirmation).toHaveTextContent('Alpha Lance');
    expect(confirmation).toHaveTextContent(/server and this browser/i);
    expect(confirmation).toHaveTextContent(/cannot be undone/i);
    let finish!: (reply: Partial<Response>) => void;
    const deleted = new Promise<Partial<Response>>((resolve) => {
      finish = resolve;
    });
    (global.fetch as jest.Mock).mockReturnValueOnce(deleted);
    await userEvent.click(screen.getByTestId('confirm-delete-btn'));
    expect(global.fetch).toHaveBeenCalledWith(
      `/api/campaigns/${mockRouteCampaignId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    act(() => {
      mockCampaignStore.getState().createCampaign('Bravo Lance', 'mercenary');
      mockRouteCampaignId = mockCampaignStore.getState().campaign!.id;
      ui.rerender(<CampaignDashboardPage />);
    });
    const kept = () => keptCampaigns().map((one) => one.id);
    expect(kept()).toContain(id);
    await act(async () => finish({ ok: true }));
    expect(kept()).not.toContain(id);
    expect(mockCampaignStore.getState().campaign?.name).toBe('Bravo Lance');
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.queryByTestId('delete-confirm-dialog')).toBeNull();
  });

  it.each([{ options: null }, { battleCorrections: [null] }])(
    'does not offer play when cached dashboard data is unreadable (%j)',
    async (bad) => {
      const cached = { ...mockCampaignStore.getState().campaign! };
      Object.assign(cached, bad);
      mockCampaignStore.setState({ campaign: cached });
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({
          repair: {
            name: 'Snow Owls',
            damage: 'newer',
            detail: 'A newer version saved this campaign.',
            save: null,
            repaired: null,
          },
        }),
      });
      await act(async () => {
        render(<CampaignDashboardPage />);
      });
      expect(screen.getByText(/Update Required/)).toBeVisible();
      expect(screen.queryByText('Manage Original')).toBeNull();
      expect(screen.queryByTestId('advance-day-btn')).toBeNull();
      expect(screen.queryByTestId('delete-campaign-btn')).toBeNull();
    },
  );

  /** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
  it.each(['recovered', 'ordinary', null])(
    'groups only a recovered pending result with day controls (%s)',
    (pending) => {
      if (pending) mockPendingOutcomes.mockReturnValue([{ matchId: pending }]);
      const original = mockCampaignStore.getState().campaign!;
      mockCampaignStore.setState({
        campaign: {
          ...original,
          battleCorrections: [
            {
              correctedAt: '2026-12-24T00:00:00Z',
              repairOf: { campaignId: 'old', name: 'First Company' },
              lost: {
                backTo: '3025-01-01',
                from: '3025-01-02',
                battleIds: [],
                recountedBattleIds: ['recovered'],
                balanceChange: 0,
                transactions: 0,
                pilots: [],
                missions: [],
                units: [],
              },
            },
          ],
        },
      });
      render(<CampaignDashboardPage />);
      expect(screen.getByText(/original.*kept/i)).toBeVisible();
      if (pending === 'recovered') {
        const actions = screen.getByRole('group', {
          name: 'Advance and Review',
        });
        expect(actions).toContainElement(screen.getByTestId('advance-day-btn'));
        expect(actions).toContainElement(
          screen.getByRole('link', { name: 'Review Result' }),
        );
      } else {
        if (pending)
          expect(
            screen.getByTestId('pending-outcomes-banner'),
          ).toHaveTextContent('1 Pending Battle Result');
        else expect(screen.queryByTestId('pending-outcomes-banner')).toBeNull();
        expect(
          screen.queryByRole('group', { name: 'Advance and Review' }),
        ).toBeNull();
      }
      expect(
        screen.getByRole('link', { name: 'View Repair Details' }),
      ).toHaveAttribute('href', `/gameplay/campaigns/${original.id}/gm-ledger`);
    },
  );

  it.each(HEADER_BUTTONS)(
    '(B9) idle: %s reaches the page handler once per click',
    async (testId, handler) => {
      render(<CampaignDashboardPage />);

      await userEvent.click(screen.getByTestId(testId));

      expect(mockHandlers[handler]).toHaveBeenCalledTimes(1);
    },
  );

  it('groups the three time steps under one action', () => {
    render(<CampaignDashboardPage />);
    const group = screen.getByRole('group', { name: 'Advance Time' });
    for (const [id] of HEADER_BUTTONS)
      expect(group).toContainElement(screen.getByTestId(id));
    expect(group).not.toContainElement(
      screen.getByTestId('day-advance-current-date'),
    );
  });

  it('(B10) all three buttons are disabled while an advance is in flight and come back when it settles', async () => {
    render(<CampaignDashboardPage />);
    for (const [testId] of HEADER_BUTTONS) {
      expect(screen.getByTestId(testId)).toBeEnabled();
    }

    act(() => mockCampaignStore.setState({ dayAdvanceInFlight: true }));
    await waitFor(() =>
      expect(screen.getByTestId('advance-day-btn')).toBeDisabled(),
    );
    for (const [testId] of HEADER_BUTTONS) {
      expect(screen.getByTestId(testId)).toBeDisabled();
      await userEvent.click(screen.getByTestId(testId));
    }
    expect(mockHandlers.handleAdvanceDay).not.toHaveBeenCalled();
    expect(mockHandlers.handleAdvanceWeek).not.toHaveBeenCalled();
    expect(mockHandlers.handleAdvanceMonth).not.toHaveBeenCalled();

    act(() => mockCampaignStore.setState({ dayAdvanceInFlight: false }));
    await waitFor(() =>
      expect(screen.getByTestId('advance-month-btn')).toBeEnabled(),
    );
    for (const [testId] of HEADER_BUTTONS) {
      expect(screen.getByTestId(testId)).toBeEnabled();
    }
  });
});
