import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const mockRouterPush = jest.fn();
const mockMaterializeCampaignMissionEncounter = jest.fn();
const mockRosterCreateMission = jest.fn();
const mockPersistCampaign = jest.fn();
const mockReportLaunchConflict = jest.fn();
const mockLoadPersistedCampaign = jest.fn();
const mockResetPersistence = jest.fn();
let mockReadinessCanLaunch = false;
let mockSelectedRosterUnits: readonly {
  readonly unitId: string;
  readonly unitName: string;
  readonly unitRef: string;
  readonly unitSource?: string;
  readonly pilotId: string;
  readonly readiness: 'Ready';
}[] = [];
let mockRouteCampaignId = 'campaign-alpha';
// Stored copies have their own suite (*.assignedDesign.test.ts); these
// units are unbound, so launch keeps the catalog rules this suite pins.
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(async () => ({ kind: 'unbound' })),
}));

jest.mock('@/lib/campaign/readiness/useReadinessAuthority', () => ({
  useReadinessAuthority: () => ({ kind: 'snapshot' }),
}));

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    pathname: '/gameplay/campaigns/[id]',
    query: { id: mockRouteCampaignId },
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({
    materializeCampaignMissionEncounter: (...args: unknown[]) =>
      mockMaterializeCampaignMissionEncounter(...args),
  }),
);
jest.mock('@/lib/campaign/readiness/missionReadinessProjection', () => ({
  buildMissionReadinessProjection: (input?: {
    readonly catalog?: { readonly status?: string };
    readonly units?: readonly unknown[];
  }) => {
    const catalogReady = input?.catalog?.status === 'ready';
    const canLaunch = mockReadinessCanLaunch && catalogReady;
    return {
      units: (input?.units ?? []).map((unit) => ({ unit })),
      canLaunch,
      selectedUnits: mockSelectedRosterUnits,
      unresolvedBlockers: canLaunch
        ? []
        : [{ message: 'No ready roster unit' }],
    };
  },
  selectedRosterUnitsForLaunch: () => mockSelectedRosterUnits,
}));

jest.mock('@/components/ui', () => ({
  buttonClasses: jest.requireActual('@/components/ui/Button').buttonClasses,
  Notice: jest.requireActual('@/components/ui/Notice').Notice,
  PageLayout: ({
    title,
    subtitle,
    children,
  }: {
    title: string;
    subtitle?: string;
    children?: React.ReactNode;
  }) => (
    <main>
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
      {children}
    </main>
  ),
  Card: ({ children }: { children?: React.ReactNode }) => (
    <section>{children}</section>
  ),
  Button: ({
    children,
    onClick,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
  }) => <button onClick={onClick}>{children}</button>,
  EmptyState: ({ title }: { title: string }) => <div>{title}</div>,
  LoadingState: () => null,
  Badge: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => <nav data-testid="campaign-navigation" />,
}));
jest.mock('@/components/campaign/coop', () => ({
  CampaignCoopRouteSurfaceConnected: () => null,
  CoopSessionControls: () => null,
}));
jest.mock('@/components/campaign/dashboard/CampaignDashboard', () => ({
  CampaignDashboard: () => <div data-testid="campaign-command-dashboard" />,
}));
jest.mock('@/components/campaign/DayReportPanel', () => ({
  DayReportPanel: () => <div data-testid="day-report-panel" />,
}));
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/CampaignSaveStatusCard',
  () => ({ CampaignSaveStatusCard: () => <div data-testid="save-status" /> }),
);
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/DailyBattleAuditFeed',
  () => ({ DailyBattleAuditFeed: () => <div data-testid="daily-audit" /> }),
);
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/PendingOutcomesBanner',
  () => ({
    PendingOutcomesBanner: () => <div data-testid="pending-outcomes" />,
  }),
);
jest.mock(
  '@/pages-modules/gameplay/campaigns/dashboard/CampaignDashboardPage.hooks',
  () => ({
    useClientReady: () => true,
    // Umbrella 10.3: null means "no head read yet", which is the ungated
    // path - these rows assert the pre-existing launch behaviour, and a
    // head here would put them through the authority gate they predate.
    useCampaignLaunchHead: () => null,
    usePendingOutcomes: () => [],
    useDailyBattleAudit: () => [],
    useOutcomeApplyErrors: () => ({}),
    useCampaignDayReports: () => ({
      dayReports: [],
      setDayReports: jest.fn(),
      handleAdvanceDay: jest.fn(),
      handleAdvanceWeek: jest.fn(),
      handleAdvanceMonth: jest.fn(),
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
    loadCampaign: (...args: unknown[]) => mockLoadPersistedCampaign(...args),
    reset: (...args: unknown[]) => mockResetPersistence(...args),
    initializeCreatedCampaign: (campaignId: string): void => {
      persistenceState.campaignId = campaignId;
    },
    saveCampaign: (...args: unknown[]) => mockPersistCampaign(...args),
    saveState: 'idle' as const,
    // Umbrella 10.3: the launch clears any prior conflict before it runs
    // and reports a stale head onto this surface instead of flattening it
    // into the generic error string.
    launchConflict: null,
    reportLaunchConflict: (...args: unknown[]) =>
      mockReportLaunchConflict(...args),
    clearLaunchConflict: () => undefined,
  };
  return {
    stopOpeningAnother: jest.fn(),
    hasUnsettledCampaignPersistence: () => false,
    useCampaignPersistenceStore: Object.assign(
      (selector: (state: typeof persistenceState) => unknown) =>
        selector(persistenceState),
      {
        getState: () => persistenceState,
        setState: (updates: Partial<typeof persistenceState>) =>
          Object.assign(persistenceState, updates),
      },
    ),
  };
});

const mockRosterState = {
  units: [] as typeof mockSelectedRosterUnits,
  pilots: [] as { pilotId: string; pilotName: string; status: string }[],
  missionCount: 0,
  createMission: mockRosterCreateMission,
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
jest.mock('@/stores/campaign/useCampaignStore', () => {
  const actual = jest.requireActual('@/stores/campaign/useCampaignStore');
  return {
    ...actual,
    useCampaignStore: () => mockCampaignStore,
  };
});

import { CampaignOwnedForceStaleError } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.ownedForces';
import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { noteOpenCampaign } from '@/stores/campaign/campaignVisit';
import { createCampaignStore } from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { createContract } from '@/types/campaign/Mission';

import CampaignDashboardPage from '../CampaignDashboardPage';
import { CampaignRosterCard } from '../CampaignDashboardPage.sections';

async function waitForLaunchReady() {
  await waitFor(() =>
    expect(screen.getByText('1 unit will deploy.')).toBeInTheDocument(),
  );
}

/** The ordinary launch selection: one ready Locust with its pilot. */
function selectReadyLocust(): void {
  mockSelectedRosterUnits = [
    {
      unitId: 'unit-alpha',
      unitName: 'Locust LCT-1V',
      unitRef: 'locust-lct-1v',
      pilotId: 'pilot-alpha',
      readiness: 'Ready',
    },
  ];
  mockRosterState.units = mockSelectedRosterUnits;
  mockRosterState.pilots = [
    { pilotId: 'pilot-alpha', pilotName: 'Ada', status: 'active' },
  ];
}

describe('CampaignDashboardPage reactivity', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockCampaignStore = createCampaignStore();
    mockRouterPush.mockReset();
    mockMaterializeCampaignMissionEncounter.mockReset();
    mockRosterCreateMission.mockReset();
    mockPersistCampaign.mockReset().mockResolvedValue({
      status: 'saved',
      retriedConflict: false,
    });
    mockLoadPersistedCampaign.mockReset().mockResolvedValue(true);
    mockResetPersistence.mockReset();
    mockReadinessCanLaunch = false;
    mockSelectedRosterUnits = [];
    mockRosterState.units = [];
    mockRosterState.pilots = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      if (!String(input).startsWith('/api/units')) {
        throw new Error(`unexpected fetch ${String(input)}`);
      }
      return {
        ok: true,
        json: async () => ({ success: true, data: [{ id: 'locust-lct-1v' }] }),
      } as Response;
    });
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

  it('F6: dismissing two legacy damage flags before a re-render keeps both dismissed', async () => {
    const flag = (sessionUnitId: string) => ({
      kind: 'combat-state' as const,
      sessionUnitId,
      reason: 'ambiguous-roster-unit' as const,
      candidateRosterUnitIds: [],
      matchIds: ['m-1'],
    });
    act(() => {
      mockCampaignStore.getState().updateCampaign({
        legacyCombatStateFlags: [
          flag('player-1-atlas-as7-d'),
          flag('player-2-locust-lct-1v'),
        ],
      });
    });
    render(<CampaignDashboardPage />);
    const dismiss = await screen.findAllByText('Dismiss');
    expect(dismiss).toHaveLength(2);

    // Both clicks land before React re-renders: each handler must read the
    // store's current flags, not the snapshot it was rendered with.
    act(() => {
      dismiss[0].click();
      dismiss[1].click();
    });

    expect(
      mockCampaignStore.getState().campaign?.legacyCombatStateFlags,
    ).toEqual([]);
  });

  it('shows an unassigned pilot blocker and its assignment link on the roster card', () => {
    const { buildMissionReadinessProjection } = jest.requireActual<
      typeof import('@/lib/campaign/readiness/missionReadinessProjection')
    >('@/lib/campaign/readiness/missionReadinessProjection');
    const units = [
      {
        unitId: 'unit-light',
        unitRef: 'locust-lct-1v',
        unitName: 'Locust',
        chassisVariant: 'LCT-1V',
        readiness: 'Ready' as const,
      },
    ];
    const projection = buildMissionReadinessProjection({
      campaignId: 'campaign-roster',
      mission: undefined,
      units,
      baseCampaignHref: '/gameplay/campaigns/campaign-roster',
    });
    render(
      <CampaignRosterCard
        units={units}
        readinessByUnitId={
          new Map(projection.units.map((entry) => [entry.unit.unitId, entry]))
        }
      />,
    );
    expect(
      projection.units[0].reasons.map(({ severity, code }) => [severity, code]),
    ).toContainEqual(['blocker', 'pilot_unassigned']);
    // The button beside it says what to do.
    expect(screen.getAllByText('No pilot assigned.')).toHaveLength(1);
    expect(screen.queryByText(/Assign one before launch/)).toBeNull();
    // Undamaged, but it cannot go out: never a green "Ready".
    expect(screen.queryByText('Ready')).not.toBeInTheDocument();
    expect(screen.getByText('blocked')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Assign Pilot' });
    expect(link).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-roster/personnel?intent=assign-pilot&unit=unit-light',
    );
    expect(link.closest('[role="alert"]')).toBeInTheDocument();
  });

  it('says the maxima are unavailable for a fought unit that has none', () => {
    mockCampaignStore.getState().updateCampaign({
      unitCombatStates: {
        'unit-light': {
          unitId: 'unit-light',
          currentArmorPerLocation: { CT: 1 },
          currentStructurePerLocation: {},
          destroyedLocations: [],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          combatReady: true,
          lastCombatOutcomeId: null,
          lastUpdated: '3025-06-15T00:00:00.000Z',
        },
      },
    });
    const units = ['unit-light', 'unit-fresh'].map((unitId) => ({
      unitId,
      unitRef: 'locust-lct-1v',
      unitName: unitId,
      chassisVariant: 'LCT-1V',
      readiness: 'Ready' as const,
    }));

    render(<CampaignRosterCard units={units} />);

    // Only the unit that has fought: the other has nothing to measure.
    expect(screen.getAllByText('Maxima unavailable')).toHaveLength(1);
  });

  it('re-renders when the active campaign changes in the store', async () => {
    render(<CampaignDashboardPage />);

    expect(
      screen.getByRole('heading', { name: 'Alpha Lance' }),
    ).toBeInTheDocument();

    act(() => {
      mockCampaignStore.getState().updateCampaign({ name: 'Bravo Lance' });
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Bravo Lance' }),
      ).toBeInTheDocument();
    });
  });

  it('materializes a playable encounter before routing a generated campaign mission', async () => {
    // Given: one ready roster unit and a materializer result that identifies
    // the fully configured encounter.
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    mockMaterializeCampaignMissionEncounter.mockResolvedValue({
      encounterId: 'encounter-ready',
      reused: false,
      missionScenarioIds: ['encounter-ready'],
    });
    render(<CampaignDashboardPage />);

    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );

    // Then: the generated mission uses the materialized encounter and keeps
    // one shared mission id across campaign, roster, and navigation state.
    await waitFor(() => {
      expect(mockMaterializeCampaignMissionEncounter).toHaveBeenCalledTimes(1);
    });
    const materializeInput =
      mockMaterializeCampaignMissionEncounter.mock.calls[0]?.[0];
    expect(
      materializeInput?.campaign.missions.get(materializeInput.missionId),
    ).toMatchObject({
      name: 'Mission 1',
      scenarioIds: [],
    });
    expect(
      materializeInput?.catalog?.status === 'ready' &&
        materializeInput?.catalog?.unitRefs?.has('locust-lct-1v'),
    ).toBe(true);
    expect(mockRosterCreateMission).toHaveBeenCalledWith(
      'Mission 1',
      ['unit-alpha'],
      'encounter-ready',
      materializeInput?.missionId,
    );
    expect(mockRouterPush).toHaveBeenCalledWith(
      `/gameplay/encounters/encounter-ready/pre-battle?campaignId=${mockRouteCampaignId}&missionId=${materializeInput?.missionId}`,
    );
    expect(mockPersistCampaign).toHaveBeenCalledTimes(1);
    expect(mockPersistCampaign.mock.invocationCallOrder[0]).toBeLessThan(
      mockRouterPush.mock.invocationCallOrder[0],
    );
    expect(
      mockCampaignStore
        .getState()
        .campaign?.missions.get(materializeInput?.missionId)?.scenarioIds,
    ).toContain('encounter-ready');
  });

  it.each([
    ['opens the battle once the server answers', 'waiting'],
    ['opens nothing for a player who has left', 'left'],
    ['does not add a mission after the campaign becomes read only', 'blocked'],
  ])('says that the server is silent, and %s', async (_what, state) => {
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    let answer: (result: object) => void = () => undefined;
    mockMaterializeCampaignMissionEncounter.mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    );
    const { unmount } = render(<CampaignDashboardPage />);
    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );
    await waitFor(() =>
      expect(mockMaterializeCampaignMissionEncounter).toHaveBeenCalled(),
    );
    const { onSilent, left } =
      mockMaterializeCampaignMissionEncounter.mock.calls[0][0];
    act(() => onSilent('Trying again…'));
    expect(screen.getByTestId('generate-mission-error')).toHaveTextContent(
      'Trying again…',
    );
    act(() => onSilent(null));
    expect(screen.queryByText('Trying again…')).toBeNull();

    expect(left.aborted).toBe(false);
    if (state === 'left') unmount();
    if (state === 'blocked')
      act(() => noteCampaignBlocked(mockRouteCampaignId));
    expect(left.aborted).toBe(state !== 'waiting');
    const withdraw = jest.fn();
    await act(async () => answer({ encounterId: 'encounter-ready', withdraw }));
    expect(withdraw).toHaveBeenCalledTimes(state === 'blocked' ? 1 : 0);
    if (state === 'blocked') {
      expect(mockRosterCreateMission).not.toHaveBeenCalled();
      expect(mockPersistCampaign).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(mockPersistCampaign).toHaveBeenCalled());
    }
    await act(async () => undefined);
    expect(mockRouterPush).toHaveBeenCalledTimes(state === 'waiting' ? 1 : 0);
  });

  it.each([
    ['refusal', 'another campaign'],
    ['refusal', 'this campaign again'],
    ['encounter', 'another campaign'],
    ['encounter', 'this campaign again'],
    ['save', 'another campaign'],
    ['save', 'this campaign again'],
  ])(
    'keeps a late %s off the page of a player who opened %s',
    async (answered, then) => {
      mockReadinessCanLaunch = true;
      selectReadyLocust();
      mockReportLaunchConflict.mockClear();
      const own = mockCampaignStore.getState().campaign!;
      /** Before the page is drawn again, so its leave signal still rests. */
      const goOn = () => {
        const other = { ...own, id: 'other', missions: new Map() };
        noteOpenCampaign({ campaign: other }, { campaign: own });
        mockCampaignStore.setState({ campaign: other });
        if (then === 'another campaign') return;
        noteOpenCampaign({ campaign: own }, { campaign: other });
        mockCampaignStore.setState({ campaign: { ...own } });
      };
      const withdraw = jest.fn();
      mockMaterializeCampaignMissionEncounter.mockImplementation(async () => {
        if (answered !== 'save') goOn();
        if (answered === 'refusal')
          throw new CampaignOwnedForceStaleError('STALE_REVISION', 'moved', {
            branchId: 'root',
            revision: 9,
            effectiveGeneration: 1,
          });
        return { encounterId: 'encounter-ready', withdraw };
      });
      if (answered === 'save')
        mockPersistCampaign.mockImplementation(async () => {
          goOn();
          return { status: 'saved' };
        });
      render(<CampaignDashboardPage />);
      await waitForLaunchReady();
      await userEvent.click(
        screen.getByRole('button', { name: 'Generate Mission' }),
      );
      await waitFor(() =>
        expect(mockMaterializeCampaignMissionEncounter).toHaveBeenCalled(),
      );
      await act(async () => undefined);
      expect(mockCampaignStore.getState().campaign?.missions.size).toBe(0);
      expect(mockReportLaunchConflict).not.toHaveBeenCalled();
      expect(mockRouterPush).not.toHaveBeenCalled();
      expect(mockPersistCampaign).toHaveBeenCalledTimes(
        answered === 'save' ? 1 : 0,
      );
      expect(mockRosterCreateMission).toHaveBeenCalledTimes(
        answered === 'save' ? 1 : 0,
      );
      expect(withdraw).toHaveBeenCalledTimes(answered === 'encounter' ? 1 : 0);
    },
  );

  it.each([
    ['solo', undefined],
    ['co-op', createHostCoopSession('ROOM1', 'match-1')],
  ])(
    'adds a generated mission to the %s campaign as it is by then',
    async (_kind, coopSession) => {
      mockReadinessCanLaunch = true;
      selectReadyLocust();
      const store = () => mockCampaignStore.getState();
      const signed = createContract({
        id: 'signed',
        name: 'Signed meanwhile',
        employerId: 'davion',
        targetId: 'liao',
      });
      store().switchCampaign({ ...store().campaign!, coopSession });
      mockMaterializeCampaignMissionEncounter.mockImplementation(async () => {
        // The campaign is read again: it was changed in another window.
        store().switchCampaign(
          {
            ...store().campaign!,
            name: 'Renamed meanwhile',
            missions: new Map([['signed', signed]]),
          },
          'server',
        );
        return { encounterId: 'encounter-ready' };
      });
      render(<CampaignDashboardPage />);
      await waitForLaunchReady();
      await userEvent.click(
        screen.getByRole('button', { name: 'Generate Mission' }),
      );
      await waitFor(() => expect(mockRouterPush).toHaveBeenCalled());
      const { name, missions } = store().campaign!;
      expect(name).toBe('Renamed meanwhile');
      expect(Array.from(missions.values(), (one) => one.name)).toEqual([
        'Signed meanwhile',
        'Mission 1',
      ]);
    },
  );

  it('records no generated mission for a pilot who left meanwhile', async () => {
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    const withdraw = jest.fn();
    mockMaterializeCampaignMissionEncounter.mockImplementation(async () => {
      // The days the player let pass while the server was slow.
      mockRosterState.pilots = mockRosterState.pilots.map((pilot) => ({
        ...pilot,
        status: 'on-leave',
      }));
      return { encounterId: 'encounter-ready', withdraw };
    });
    render(<CampaignDashboardPage />);
    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );
    expect(
      await screen.findByText(/Ada is on leave and cannot deploy/),
    ).toBeInTheDocument();
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(mockCampaignStore.getState().campaign?.missions.size).toBe(0);
    expect(mockRosterCreateMission).not.toHaveBeenCalled();
    expect(mockPersistCampaign).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('records no generated mission for a campaign that is hosted meanwhile', async () => {
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    const withdraw = jest.fn();
    mockMaterializeCampaignMissionEncounter.mockImplementation(async () => {
      const { campaign, switchCampaign } = mockCampaignStore.getState();
      switchCampaign(
        {
          ...campaign!,
          coopSession: createHostCoopSession('ROOM1', 'match-1'),
        },
        'server',
      );
      return { encounterId: 'encounter-ready', withdraw };
    });
    render(<CampaignDashboardPage />);
    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );
    expect(
      await screen.findByText(/: The co-op session of this campaign changed/),
    ).toBeInTheDocument();
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(mockCampaignStore.getState().campaign?.missions.size).toBe(0);
    expect(mockRosterCreateMission).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('records no generated mission when a listener opens another campaign', async () => {
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    const own = mockCampaignStore.getState().campaign!;
    const other = { ...own, id: 'other', missions: new Map() };
    mockMaterializeCampaignMissionEncounter.mockResolvedValue({
      encounterId: 'encounter-ready',
    });
    render(<CampaignDashboardPage />);
    await waitForLaunchReady();
    const stop = mockCampaignStore.subscribe(({ campaign }) => {
      if (!campaign?.missions.size) return;
      stop();
      noteOpenCampaign({ campaign: other }, { campaign: own });
      mockCampaignStore.setState({ campaign: other });
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );
    await waitFor(() =>
      expect(mockCampaignStore.getState().campaign?.id).toBe('other'),
    );
    await act(async () => undefined);
    expect(mockCampaignStore.getState().campaign?.missions.size).toBe(0);
    expect(mockRosterCreateMission).not.toHaveBeenCalled();
    expect(mockPersistCampaign).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('escapes a materialized encounter id when routing a generated campaign mission', async () => {
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    mockMaterializeCampaignMissionEncounter.mockResolvedValue({
      encounterId: 'enc/1 #a&b',
      reused: false,
      missionScenarioIds: ['enc/1 #a&b'],
    });
    render(<CampaignDashboardPage />);

    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );

    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledTimes(1);
    });
    const missionId =
      mockMaterializeCampaignMissionEncounter.mock.calls[0]?.[0]?.missionId;
    expect(mockRouterPush).toHaveBeenCalledWith(
      `/gameplay/encounters/enc%2F1%20%23a%26b/pre-battle?${new URLSearchParams(
        {
          campaignId: mockRouteCampaignId,
          missionId,
        },
      ).toString()}`,
    );
  });

  it('re-reads stored copies at launch and stops on a refusal before materializing', async () => {
    const { fetchAssignedDesign } = jest.requireMock<{
      fetchAssignedDesign: jest.Mock;
    }>('@/lib/campaign/fetchAssignedDesign');
    fetchAssignedDesign.mockClear();
    fetchAssignedDesign.mockResolvedValueOnce({
      kind: 'refused',
      message: 'roster unit unit-alpha names a different design',
    });
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    render(<CampaignDashboardPage />);

    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );

    expect(
      await screen.findByText(/names a different design/),
    ).toBeInTheDocument();
    expect(fetchAssignedDesign).toHaveBeenCalledWith(
      mockRouteCampaignId,
      expect.objectContaining({ unitId: 'unit-alpha' }),
    );
    expect(mockMaterializeCampaignMissionEncounter).not.toHaveBeenCalled();
    expect(mockRosterCreateMission).not.toHaveBeenCalled();
    expect(mockPersistCampaign).not.toHaveBeenCalled();
  });

  it('keeps the dashboard in place when the generated mission checkpoint fails', async () => {
    mockReadinessCanLaunch = true;
    selectReadyLocust();
    mockMaterializeCampaignMissionEncounter.mockResolvedValue({
      encounterId: 'encounter-unsaved',
      reused: false,
      missionScenarioIds: ['encounter-unsaved'],
    });
    mockPersistCampaign.mockResolvedValue({
      status: 'error',
      errorMessage: 'disk unavailable',
      retriedConflict: false,
    });

    render(<CampaignDashboardPage />);
    await waitForLaunchReady();
    await userEvent.click(
      screen.getByRole('button', { name: 'Generate Mission' }),
    );

    expect(
      await screen.findByTestId('generate-mission-error'),
    ).toHaveTextContent('disk unavailable');
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it.each(['stays', 'switches', 'returns'])(
    'keeps a late custom design refusal with its visit when the player %s',
    async (destination) => {
      const { fetchAssignedDesign } = jest.requireMock<{
        fetchAssignedDesign: jest.Mock;
      }>('@/lib/campaign/fetchAssignedDesign');
      mockReadinessCanLaunch = true;
      mockSelectedRosterUnits = [
        {
          unitId: 'unit-custom',
          unitName: 'Custom Atlas',
          unitRef: 'locust-lct-1v',
          unitSource: 'custom',
          pilotId: 'pilot-alpha',
          readiness: 'Ready',
        },
      ];
      const own = mockCampaignStore.getState().campaign!;
      const other = {
        ...own,
        id: 'other',
        name: 'Bravo Company',
        missions: new Map(),
      };
      const page = render(<CampaignDashboardPage />);
      await waitForLaunchReady();
      const gate = Promise.withResolvers<void>();
      fetchAssignedDesign.mockClear();
      fetchAssignedDesign.mockImplementationOnce(async () => {
        await gate.promise;
        return { kind: 'unbound' };
      });
      await userEvent.click(
        screen.getByRole('button', { name: 'Generate Mission' }),
      );
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
      const open = (next: typeof own, previous: typeof own) => {
        noteOpenCampaign({ campaign: next }, { campaign: previous });
        mockRouteCampaignId = next.id;
        act(() => mockCampaignStore.setState({ campaign: next }));
        page.rerender(<CampaignDashboardPage />);
      };
      if (destination !== 'stays') open(other, own);
      if (destination === 'returns') open({ ...own }, other);
      await act(async () => gate.resolve());
      if (destination === 'stays') {
        expect(screen.getByTestId('generate-mission-error')).toHaveTextContent(
          'cannot launch yet',
        );
      } else {
        expect(
          screen.queryByTestId('generate-mission-error'),
        ).not.toBeInTheDocument();
      }
      expect(mockMaterializeCampaignMissionEncounter).not.toHaveBeenCalled();
      expect(mockPersistCampaign).not.toHaveBeenCalled();
      expect(mockRouterPush).not.toHaveBeenCalled();
    },
  );
});
