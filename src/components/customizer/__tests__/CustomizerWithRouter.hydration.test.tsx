import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { useRouter } from 'next/router';
import React from 'react';

import CustomizerWithRouter from '@/components/customizer/CustomizerWithRouter';
import { clearAllStores, getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore, type TabInfo } from '@/stores/useTabManagerStore';

jest.mock('next/router', () => ({ useRouter: jest.fn() }));

// Keep the real tab UI, controller, storage, and unit creation. Campaign
// orchestration, catalog reads, and the editor body are outside this seam.
jest.mock(
  '@/components/customizer/campaign/useCampaignCustomizerRouting',
  () => ({
    useCampaignCustomizerRouting: () => ({
      campaignRoute: null,
      campaignSession: null,
      isCampaignLoading: false,
      isCampaignSyncPending: false,
      returnToCampaign: jest.fn(),
      unavailableUnitId: null,
    }),
  }),
);

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: () => Promise.resolve([]) }),
}));

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

jest.mock('@/hooks/useAutoSaveIndicator', () => ({
  useAutoSaveIndicator: jest.fn(),
}));

jest.mock('@/components/customizer/UnitTypeRouter', () => ({
  UnitTypeRouter: ({
    activeTab,
    onTabChange,
  }: {
    activeTab: TabInfo | null;
    onTabChange: (tabId: string) => void;
  }) => {
    if (activeTab?.name === 'Crashing Unit') throw new Error('editor failed');
    return (
      <>
        <div>
          {activeTab ? `Editing ${activeTab.name}` : 'No unit selected'}
        </div>
        <button onClick={() => onTabChange('preview')}>Open Preview</button>
      </>
    );
  },
}));

describe('CustomizerWithRouter hydration recovery', () => {
  beforeEach(() => {
    localStorage.clear();
    clearAllStores(true);
    useTabManagerStore.setState({
      tabs: [],
      activeTabId: null,
      isLoading: true,
      isNewTabModalOpen: false,
    });
    jest.mocked(useRouter).mockReturnValue({
      route: '/customizer/[[...slug]]',
      query: {},
      asPath: '/customizer',
      pathname: '/customizer/[[...slug]]',
      basePath: '',
      isLocaleDomain: false,
      isFallback: false,
      isPreview: false,
      isReady: true,
      push: jest.fn(),
      replace: jest.fn(),
      reload: jest.fn(),
      back: jest.fn(),
      forward: jest.fn(),
      prefetch: jest.fn(),
      beforePopState: jest.fn(),
      events: { on: jest.fn(), off: jest.fn(), emit: jest.fn() },
    });
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    clearAllStores(true);
    localStorage.clear();
  });

  it.each([
    ['corrupt JSON', '{broken'],
    [
      'a null tab',
      JSON.stringify({
        state: { tabs: [null], activeTabId: null },
        version: 0,
      }),
    ],
  ])('allows creating a unit after hydrating %s', async (_label, payload) => {
    localStorage.setItem('megamek-tab-manager', payload);

    render(<CustomizerWithRouter />);

    const createUnit = await screen.findByRole('button', {
      name: 'Create Unit',
    });
    expect(useTabManagerStore.getState().isLoading).toBe(false);
    expect(
      screen.queryByRole('status', { name: 'Loading customizer' }),
    ).not.toBeInTheDocument();
    fireEvent.click(createUnit);

    expect(await screen.findByText(/^Editing /)).toBeInTheDocument();
    const { tabs, activeTabId } = useTabManagerStore.getState();
    expect(tabs).toHaveLength(1);
    expect(tabs[0].id).toBe(activeTabId);
    expect(getUnitStore(tabs[0].id)).toBeDefined();
  });

  it('finishes the component hydration gate when rehydrate rejects', async () => {
    useTabManagerStore.getState().setLoading(false);
    jest
      .spyOn(useTabManagerStore.persist, 'rehydrate')
      .mockRejectedValueOnce(new Error('rehydrate rejected'));

    render(<CustomizerWithRouter />);

    expect(
      await screen.findByRole('button', { name: 'Create Unit' }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('status', { name: 'Loading customizer' }),
    ).not.toBeInTheDocument();
  });

  it('drops the router error fallback when another unit is selected', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const crashing = '00000000-0000-4000-8000-0000000000e1';
    const healthy = '00000000-0000-4000-8000-0000000000e2';
    const unitTab = (id: string, name: string) => ({
      id,
      name,
      tonnage: 50,
      techBase: 'Inner Sphere',
      unitType: 'BattleMech',
    });
    localStorage.setItem(
      'megamek-tab-manager',
      JSON.stringify({
        state: {
          tabs: [
            unitTab(crashing, 'Crashing Unit'),
            unitTab(healthy, 'Healthy Unit'),
          ],
          activeTabId: crashing,
        },
        version: 0,
      }),
    );

    try {
      render(<CustomizerWithRouter />);
      expect(
        await screen.findByText('Something went wrong'),
      ).toBeInTheDocument();

      act(() => useTabManagerStore.getState().selectTab(healthy));

      expect(
        await screen.findByText('Editing Healthy Unit'),
      ).toBeInTheDocument();
      expect(
        screen.queryByText('Something went wrong'),
      ).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('stays on a newly selected unit while the address still names the old one', async () => {
    const oldUnit = '00000000-0000-4000-8000-0000000000a1';
    const newUnit = '00000000-0000-4000-8000-0000000000a2';
    const router = jest.mocked(useRouter)();
    const push = jest.fn();
    jest.mocked(useRouter).mockReturnValue({
      ...router,
      query: { slug: [oldUnit, 'preview'] },
      asPath: `/customizer/${oldUnit}/preview`,
      push,
    });
    const unitTab = (id: string, name: string) => ({
      id,
      name,
      tonnage: 50,
      techBase: 'Inner Sphere',
      unitType: 'BattleMech',
    });
    localStorage.setItem(
      'megamek-tab-manager',
      JSON.stringify({
        state: {
          tabs: [unitTab(oldUnit, 'Old Unit'), unitTab(newUnit, 'New Unit')],
          activeTabId: oldUnit,
        },
        version: 0,
      }),
    );
    render(<CustomizerWithRouter />);
    expect(await screen.findByText('Editing Old Unit')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'New Unit' }));

    expect(screen.getByText('Editing New Unit')).toBeInTheDocument();
    expect(useTabManagerStore.getState().activeTabId).toBe(newUnit);
    // The old unit keeps its place in the browser's history.
    expect(push).toHaveBeenLastCalledWith(
      `/customizer/${newUnit}/structure`,
      undefined,
      { shallow: true },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open Preview' }));
    expect(push).toHaveBeenLastCalledWith(
      `/customizer/${newUnit}/preview`,
      undefined,
      { shallow: true },
    );
  });
});
