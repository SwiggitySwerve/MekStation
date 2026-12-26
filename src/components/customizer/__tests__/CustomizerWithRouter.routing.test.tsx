import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useRouter } from 'next/router';
import React from 'react';

import CustomizerWithRouter from '@/components/customizer/CustomizerWithRouter';
import { useCustomizerConfirmation } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { type CampaignCustomizerRouteState } from '@/lib/campaign/customizer/campaignCustomizerRoute';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { RulesLevel } from '@/types/enums/RulesLevel';

const UNIT_ID = '1d1f3290-748c-469c-a534-79e9dd09a115';
const mockRoutingConfirm = jest.fn();

function MockUnitRouterProbe({
  activeTabId,
  activeTab,
}: {
  activeTabId: string;
  activeTab?: { id: string };
}) {
  const [count, setCount] = React.useState(0);
  return (
    <div
      data-testid="unit-type-router"
      data-active-tab={activeTabId}
      data-rendered-unit={activeTab?.id}
    >
      <button onClick={() => setCount(count + 1)}>Controller {count}</button>
    </div>
  );
}

/**
 * Requests a confirmation from above the per-unit keyed router boundary (where
 * MultiUnitTabs sits), so it stays mounted across a unit switch and only the
 * provider's scope can close its dialog.
 */
function MockTabsProbe() {
  const [requests, setRequests] = React.useState(0);
  const { requestConfirmation } = useCustomizerConfirmation();
  return (
    <button
      onClick={() => {
        setRequests(requests + 1);
        requestConfirmation({
          title: 'Confirm route action',
          message: 'Apply?',
          isCurrent: () => true,
          onConfirm: mockRoutingConfirm,
        });
      }}
    >
      Request route action {requests}
    </button>
  );
}

const mockTabManagerState = {
  tabs: [{ id: UNIT_ID, unitType: 'BattleMech' }],
  activeTabId: UNIT_ID,
  isLoading: false,
  selectTab: jest.fn(),
  addTab: jest.fn(),
  setLastSubTab: jest.fn(),
  getLastSubTab: jest.fn(() => 'preview'),
};

const mockCampaignRoutingState = {
  campaignRoute: null as CampaignCustomizerRouteState | null,
  campaignSession: null as unknown,
  isCampaignLoading: false,
  isCampaignSyncPending: false,
  returnToCampaign: jest.fn(),
  unavailableUnitId: null as string | null,
  unavailableReason: null as string | null,
};

jest.mock('next/router', () => ({ useRouter: jest.fn() }));

jest.mock('@/stores/useTabManagerStore', () => ({
  useTabManagerStore: Object.assign(jest.fn(), {
    persist: { rehydrate: jest.fn(() => Promise.resolve()) },
    subscribe: () => () => undefined,
    getState: () => ({ tabs: [] }),
  }),
}));

jest.mock('@/components/common', () => ({
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock(
  '@/components/customizer/campaign/CampaignCustomizerSessionContext',
  () => ({
    CampaignCustomizerSessionProvider: ({
      children,
    }: {
      children: React.ReactNode;
    }) => <>{children}</>,
  }),
);

jest.mock(
  '@/components/customizer/campaign/useCampaignCustomizerRouting',
  () => ({
    useCampaignCustomizerRouting: () => mockCampaignRoutingState,
  }),
);

jest.mock('@/components/customizer/tabs', () => ({
  MultiUnitTabs: ({ children }: { children: React.ReactNode }) => (
    <>
      <MockTabsProbe />
      {children}
    </>
  ),
}));

jest.mock('@/hooks/useAutoSaveIndicator', () => ({
  useAutoSaveIndicator: jest.fn(),
}));

jest.mock('@/components/customizer/UnitTypeRouter', () => ({
  UnitTypeRouter: (props: React.ComponentProps<typeof MockUnitRouterProbe>) => (
    <MockUnitRouterProbe {...props} />
  ),
}));

function mockCustomizerRoute(slug: string[]) {
  const router = {
    query: { slug },
    asPath: '/customizer/' + slug.join('/'),
    pathname: '/customizer/[[...slug]]',
    isReady: true,
    push: jest.fn(),
    replace: jest.fn(),
  } as unknown as ReturnType<typeof useRouter>;
  jest.mocked(useRouter).mockReturnValue(router);
  return router;
}

describe('CustomizerWithRouter route and persisted-tab composition', () => {
  beforeEach(() => {
    mockTabManagerState.tabs = [{ id: UNIT_ID, unitType: 'BattleMech' }];
    mockTabManagerState.activeTabId = UNIT_ID;
    Object.assign(mockCampaignRoutingState, {
      campaignRoute: null,
      campaignSession: null,
      isCampaignLoading: false,
      isCampaignSyncPending: false,
      unavailableUnitId: null,
    });
    (useTabManagerStore as unknown as jest.Mock).mockImplementation(
      (selector: (state: typeof mockTabManagerState) => unknown) =>
        selector(mockTabManagerState),
    );
    (useTabManagerStore.persist.rehydrate as jest.Mock).mockResolvedValue(
      undefined,
    );
  });

  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
    useCampaignPersistenceStore.getState().reset();
  });

  it('keeps explicit Structure selected when persisted state says Preview', async () => {
    mockCustomizerRoute([UNIT_ID, 'structure']);
    render(<CustomizerWithRouter />);

    await waitFor(() => {
      expect(screen.getByTestId('unit-type-router')).toHaveAttribute(
        'data-active-tab',
        'structure',
      );
    });
  });

  it.each([
    ['BattleMech', 'turret', 'structure'],
    ['BattleMech', 'no-such-tab', 'preview'],
    ['Vehicle', 'criticals', 'structure'],
    ['Infantry', 'turret', 'platoon'],
    ['DropShip', 'armor-x', 'preview'],
  ])(
    'corrects the address of a %s that names the tab %s',
    async (unitType, word, shown) => {
      mockTabManagerState.tabs = [{ id: UNIT_ID, unitType }];
      const router = mockCustomizerRoute([UNIT_ID, word]);
      render(<CustomizerWithRouter />);

      await waitFor(() =>
        expect(router.replace).toHaveBeenCalledWith(
          `/customizer/${UNIT_ID}/${shown}`,
          undefined,
          { shallow: true },
        ),
      );
      expect(screen.getByTestId('unit-type-router')).toHaveAttribute(
        'data-active-tab',
        shown,
      );
      // A step of its own would bring the Back button to the wrong word again.
      expect(router.push).not.toHaveBeenCalled();
    },
  );

  it.each([[[UNIT_ID, 'armor']], [[UNIT_ID]]])(
    'leaves the address %s as it is',
    async (slug) => {
      const router = mockCustomizerRoute(slug);
      render(<CustomizerWithRouter />);
      await screen.findByTestId('unit-type-router');
      expect(router.replace).not.toHaveBeenCalled();
      expect(router.push).not.toHaveBeenCalled();
    },
  );

  it('uses rendered unit scope and remounts the editor subtree on a unit switch', async () => {
    const show = Object.getOwnPropertyDescriptor(
      HTMLDialogElement.prototype,
      'showModal',
    );
    const close = Object.getOwnPropertyDescriptor(
      HTMLDialogElement.prototype,
      'close',
    );
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    });
    const router = mockCustomizerRoute([UNIT_ID, 'structure']);
    const view = render(<CustomizerWithRouter />);
    try {
      await waitFor(() =>
        expect(screen.getByTestId('unit-type-router')).toBeInTheDocument(),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Controller 0' }));
      fireEvent.click(
        screen.getByRole('button', { name: 'Request route action 0' }),
      );
      expect(
        screen.getByRole('dialog', { name: 'Confirm route action' }),
      ).toBeInTheDocument();
      const secondId = 'unit-b';
      mockTabManagerState.tabs = [
        ...mockTabManagerState.tabs,
        { id: secondId, unitType: 'Vehicle' },
      ];
      mockTabManagerState.activeTabId = secondId;
      view.rerender(<CustomizerWithRouter />);
      expect(router.query.slug).toEqual([UNIT_ID, 'structure']);
      expect(screen.getByTestId('unit-type-router')).toHaveAttribute(
        'data-rendered-unit',
        secondId,
      );
      // The requester sits above the keyed boundary and stayed mounted, so the
      // dialog closed because the provider's unit scope changed.
      expect(
        screen.getByRole('button', { name: 'Request route action 1' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // The router boundary is keyed per unit, so editor state starts fresh.
      expect(
        screen.getByRole('button', { name: 'Controller 0' }),
      ).toBeInTheDocument();
      expect(mockRoutingConfirm).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      for (const [key, descriptor] of [
        ['showModal', show],
        ['close', close],
      ] as const) {
        if (descriptor)
          Object.defineProperty(HTMLDialogElement.prototype, key, descriptor);
        else Reflect.deleteProperty(HTMLDialogElement.prototype, key);
      }
    }
  });

  it('restores persisted Preview when the URL omits its tab', async () => {
    mockCustomizerRoute([UNIT_ID]);
    render(<CustomizerWithRouter />);

    await waitFor(() => {
      expect(screen.getByTestId('unit-type-router')).toHaveAttribute(
        'data-active-tab',
        'preview',
      );
    });
  });
  it('shows the campaign save indicator after hydration and on unavailable-unit return', async () => {
    const router = mockCustomizerRoute([UNIT_ID, 'structure']);
    const campaignRoute: CampaignCustomizerRouteState = {
      mode: 'campaign-refit',
      campaignId: 'campaign-1',
      unitId: 'roster-unit-1',
      missionId: 'mission-1',
      returnTo: 'mission-readiness',
      campaignDate: '3025-01-01',
      budget: 1000,
      rulesLevel: RulesLevel.STANDARD,
      refitConstraints: 'field',
      editorUnitId: UNIT_ID,
    };
    router.query = {
      ...router.query,
      mode: campaignRoute.mode,
      campaignId: campaignRoute.campaignId,
      unitId: campaignRoute.unitId,
    };
    mockCampaignRoutingState.campaignRoute = campaignRoute;
    useCampaignPersistenceStore.setState({
      campaignId: campaignRoute.campaignId,
      saveState: 'conflict',
      dirty: true,
      saveConflict: {
        reason: 'local-edits-predate-server',
        recoveryAction: 'resync-to-active-head',
        conflictingFields: [],
        currentVersion: 9,
        localBaseVersion: 7,
      },
    });
    let finishHydration!: () => void;
    (useTabManagerStore.persist.rehydrate as jest.Mock).mockReturnValue(
      new Promise<void>((resolve) => {
        finishHydration = resolve;
      }),
    );
    const view = render(<CustomizerWithRouter />);
    expect(screen.queryByTestId('unit-type-router')).not.toBeInTheDocument();
    await act(async () => {
      finishHydration();
    });
    expect(screen.getByTestId('unit-type-router')).toHaveAttribute(
      'data-active-tab',
      'structure',
    );
    expect(router.replace).not.toHaveBeenCalled();
    expect(
      screen.getByRole('status', { name: 'Campaign save status' }),
    ).toHaveTextContent('Changes unsent');
    expect(
      screen.getByRole('link', { name: /Campaign save: Conflict/i }),
    ).toHaveAttribute(
      'href',
      '/gameplay/campaigns/campaign-1#campaign-save-status',
    );
    mockCampaignRoutingState.unavailableUnitId = campaignRoute.unitId;
    mockCampaignRoutingState.unavailableReason =
      'Atlas has no design on record, so its refit cannot be priced.';
    view.rerender(<CustomizerWithRouter />);
    expect(screen.queryByTestId('unit-type-router')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Atlas has no design on record, so its refit cannot be priced.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: 'Campaign save status' }),
    ).toHaveTextContent('Changes unsent');
    fireEvent.click(screen.getByRole('button', { name: 'Return to Campaign' }));
    expect(mockCampaignRoutingState.returnToCampaign).toHaveBeenCalledTimes(1);
  });
});
