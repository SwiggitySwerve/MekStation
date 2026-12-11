import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React, { useRef } from 'react';

import type { ExportDialogProps } from '@/components/vault/ExportDialog';

import {
  clearAllStores,
  createAndRegisterUnit,
  getUnitStore,
} from '@/stores/unitStoreRegistry';
import { useIdentityStore } from '@/stores/useIdentityStore';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { MultiUnitTabs } from '../MultiUnitTabs';
import { buildActiveUnitExportData } from '../useMultiUnitTabsController.helpers';

let nextExportInstanceId = 0;
let lastOpenExportInstanceId: number | null = null;
let exportMountCount = 0;

let nextUnsavedInstanceId = 0;
let lastOpenUnsavedInstanceId: number | null = null;

const router = { push: jest.fn(), query: {} };
jest.mock('next/router', () => ({ useRouter: () => router }));
const mockShowToast = jest.fn();
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({ isValid: true }),
}));
jest.mock('@/components/customizer/dialogs/SaveUnitDialog', () => ({
  SaveUnitDialog: () => null,
}));
jest.mock('@/components/customizer/dialogs/UnitLoadDialog', () => ({
  UnitLoadDialog: () => null,
}));
jest.mock('../NewTabModal', () => ({ NewTabModal: () => null }));
jest.mock('../SavedHistoryDialog', () => ({ SavedHistoryDialog: () => null }));
jest.mock('../useMultiUnitTabsController.helpers', () => {
  const actual = jest.requireActual<
    typeof import('../useMultiUnitTabsController.helpers')
  >('../useMultiUnitTabsController.helpers');
  return {
    ...actual,
    buildActiveUnitExportData: jest.fn(actual.buildActiveUnitExportData),
  };
});
const mockedBuildActiveUnitExportData = jest.mocked(buildActiveUnitExportData);
const { buildActiveUnitExportData: realBuildActiveUnitExportData } =
  jest.requireActual<typeof import('../useMultiUnitTabsController.helpers')>(
    '../useMultiUnitTabsController.helpers',
  );

jest.mock('next/dynamic', () => {
  const actualExport = jest.requireActual<
    typeof import('@/components/vault/ExportDialog')
  >('@/components/vault/ExportDialog');
  const TrackedExportDialog: React.FC<ExportDialogProps> = (props) => {
    const instanceId = useRef<number | null>(null);
    if (instanceId.current === null) {
      nextExportInstanceId += 1;
      instanceId.current = nextExportInstanceId;
      exportMountCount += 1;
    }
    if (props.isOpen) {
      lastOpenExportInstanceId = instanceId.current;
    }
    return <actualExport.ExportDialog {...props} />;
  };
  return {
    __esModule: true,
    default: (loader: () => Promise<unknown>) =>
      loader.toString().includes('ExportDialog')
        ? TrackedExportDialog
        : () => null,
  };
});

jest.mock('@/components/customizer/dialogs/UnsavedChangesDialog', () => {
  const actual = jest.requireActual<
    typeof import('@/components/customizer/dialogs/UnsavedChangesDialog')
  >('@/components/customizer/dialogs/UnsavedChangesDialog');
  const TrackedUnsavedChangesDialog: typeof actual.UnsavedChangesDialog = (
    props,
  ) => {
    const instanceId = useRef<number | null>(null);
    if (instanceId.current === null) {
      nextUnsavedInstanceId += 1;
      instanceId.current = nextUnsavedInstanceId;
    }
    if (props.isOpen) {
      lastOpenUnsavedInstanceId = instanceId.current;
    }
    return <actual.UnsavedChangesDialog {...props} />;
  };
  return {
    ...actual,
    UnsavedChangesDialog: TrackedUnsavedChangesDialog,
  };
});

function registerMechTab(id: string, name: string, isModified = false) {
  const store = createAndRegisterUnit({
    id,
    name,
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  store.setState({ chassis: name, model: 'V1', isModified });
  return {
    id,
    name,
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    unitType: UnitType.BATTLEMECH,
  };
}

function openExportMenuAndClickExport(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Unit Actions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Export Active Unit' }));
}

describe('MultiUnitTabs export session and dialog keying (A9-3)', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();
  // The equipment registry also fetches on mount; only sign requests matter here.
  const signBodies = () =>
    fetchMock.mock.calls
      .filter(([url]) => String(url).includes('/api/vault/sign'))
      .map(([, init]) => JSON.parse((init as RequestInit).body as string));
  const signedResponseBody = {
    success: true,
    bundle: {
      metadata: {
        version: '1.0.0',
        contentType: 'unit',
        itemCount: 1,
        author: {
          displayName: 'Test Commander',
          publicKey: 'test-public-key',
          friendCode: 'TEST-1234',
        },
        createdAt: '2026-12-09T00:00:00.000Z',
        appVersion: '0.0.0-test',
      },
      payload: '[]',
      signature: 'sig',
    },
    suggestedFilename: 'unit.mekbundle',
  };

  beforeEach(() => {
    localStorage.clear();
    clearAllStores();
    jest.clearAllMocks();
    mockedBuildActiveUnitExportData.mockImplementation(
      realBuildActiveUnitExportData,
    );
    nextExportInstanceId = 0;
    lastOpenExportInstanceId = null;
    exportMountCount = 0;
    nextUnsavedInstanceId = 0;
    lastOpenUnsavedInstanceId = null;
    useTabManagerStore.setState({
      tabs: [],
      activeTabId: null,
      isLoading: false,
    });
    useIdentityStore.setState({
      initialized: true,
      hasIdentity: true,
      isUnlocked: true,
      loading: false,
      error: null,
      publicIdentity: {
        displayName: 'Test Commander',
        publicKey: 'test-public-key',
        friendCode: 'TEST-1234',
      },
    });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => signedResponseBody,
    });
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    clearAllStores();
    localStorage.clear();
  });

  it('captures edits made after tab activation when Export opens, and keeps that snapshot while open', async () => {
    const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
    useTabManagerStore.setState({ tabs: [tabA], activeTabId: tabA.id });

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    // Edit after tab activation.
    act(() => {
      getUnitStore(tabA.id)!.setState({
        name: 'Atlas AS7-Edited',
        chassis: 'Atlas',
        model: 'AS7-Edited',
      });
    });

    openExportMenuAndClickExport();

    // Mutate again while the dialog is open: D-a9-export freezes the snapshot at open.
    act(() => {
      getUnitStore(tabA.id)!.setState({
        name: 'Atlas AS7-WhileOpen',
        chassis: 'Atlas',
        model: 'AS7-WhileOpen',
      });
    });

    const dialog = screen.getByRole('dialog');
    fireEvent.change(
      within(dialog).getByPlaceholderText('Enter your vault password'),
      { target: { value: 'vault-pass-123' } },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));

    await waitFor(() => expect(signBodies()).toHaveLength(1));
    const firstBody = signBodies()[0];
    expect(firstBody.items[0].name).toBe('Atlas AS7-Edited');
    expect(firstBody.items[0].data.name).toBe('Atlas AS7-Edited');

    // Close and reopen: the new open session snapshots the newer edit.
    fireEvent.click(
      await within(dialog).findByRole('button', { name: 'Close' }),
    );
    openExportMenuAndClickExport();

    const secondDialog = screen.getByRole('dialog');
    fireEvent.change(
      within(secondDialog).getByPlaceholderText('Enter your vault password'),
      { target: { value: 'vault-pass-123' } },
    );
    fireEvent.click(
      within(secondDialog).getByRole('button', { name: 'Export' }),
    );

    await waitFor(() => expect(signBodies()).toHaveLength(2));
    const secondBody = signBodies()[1];
    expect(secondBody.items[0].name).toBe('Atlas AS7-WhileOpen');
    expect(secondBody.items[0].data.name).toBe('Atlas AS7-WhileOpen');
  });

  it('does not leak description or password across tabs and mounts a fresh ExportDialog per open session', () => {
    const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
    const tabB = registerMechTab('mech-b', 'Timber Wolf Prime');
    useTabManagerStore.setState({ tabs: [tabA, tabB], activeTabId: tabA.id });

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    const mountedBeforeOpen = exportMountCount;

    // Open on A and type description + password.
    openExportMenuAndClickExport();
    const firstInstanceA = lastOpenExportInstanceId;
    expect(firstInstanceA).not.toBeNull();

    const dialogA = screen.getByRole('dialog');
    fireEvent.change(
      within(dialogA).getByPlaceholderText(
        'Add a description for this export...',
      ),
      { target: { value: 'Description for A' } },
    );
    fireEvent.change(
      within(dialogA).getByPlaceholderText('Enter your vault password'),
      { target: { value: 'secret-for-a' } },
    );

    // Tab switch while open (e.g. browser Back/Forward) must not carry A's
    // description or password onto B.
    act(() => {
      useTabManagerStore.setState({ activeTabId: tabB.id });
    });
    // The tab switch ends A's export session.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    openExportMenuAndClickExport();

    const dialogB = screen.getByRole('dialog');
    expect(
      within(dialogB).getByPlaceholderText(
        'Add a description for this export...',
      ),
    ).toHaveValue('');
    expect(
      within(dialogB).getByPlaceholderText('Enter your vault password'),
    ).toHaveValue('');
    expect(mountedBeforeOpen).toBe(0);
    const instanceB = lastOpenExportInstanceId;
    expect(instanceB).not.toBe(firstInstanceA);

    // Close and reopen on the same tab B: seq increments and remounts fresh.
    fireEvent.click(within(dialogB).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    openExportMenuAndClickExport();
    const secondInstanceB = lastOpenExportInstanceId;
    expect(secondInstanceB).not.toBe(instanceB);
  });

  // W2.2-vaultsignnav: Back/Forward mid-sign must not lose the signed bundle.
  it('keeps the export session through tab changes while a sign is in flight or its bundle is unclaimed', async () => {
    const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
    const tabB = registerMechTab('mech-b', 'Timber Wolf Prime');
    useTabManagerStore.setState({ tabs: [tabA, tabB], activeTabId: tabA.id });
    let releaseSign: () => void = () => undefined;
    fetchMock.mockImplementation((url: string) =>
      String(url).includes('/api/vault/sign')
        ? new Promise((resolve) => {
            releaseSign = () =>
              resolve({ ok: true, json: async () => signedResponseBody });
          })
        : Promise.resolve({ ok: true, json: async () => signedResponseBody }),
    );

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    openExportMenuAndClickExport();
    const dialog = screen.getByRole('dialog');
    fireEvent.change(
      within(dialog).getByPlaceholderText('Enter your vault password'),
      { target: { value: 'vault-pass-123' } },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(signBodies()).toHaveLength(1));
    expect(
      within(dialog).getByRole('button', { name: 'Exporting...' }),
    ).toBeDisabled();

    // Back/Forward mid-sign: the dialog stays, still signing A's snapshot.
    act(() => {
      useTabManagerStore.setState({ activeTabId: tabB.id });
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Exporting...' }),
    ).toBeInTheDocument();
    expect(mockShowToast).not.toHaveBeenCalled();

    await act(async () => {
      releaseSign();
    });

    // The bundle is reachable, so the success toast is true.
    expect(
      await screen.findByRole('heading', { name: 'Export Complete' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Download File' }),
    ).toBeInTheDocument();
    expect(mockShowToast).toHaveBeenCalledTimes(1);
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'Unit exported successfully',
      variant: 'success',
    });
    expect(signBodies()[0].items[0].name).toBe('Atlas AS7-D');

    // Another tab change must not drop the unclaimed bundle either.
    act(() => {
      useTabManagerStore.setState({ activeTabId: tabA.id });
    });
    expect(
      screen.getByRole('heading', { name: 'Export Complete' }),
    ).toBeInTheDocument();

    // Closing it yourself still ends the session, and the next tab change
    // with a fresh, idle session ends that one as before.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    openExportMenuAndClickExport();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => {
      useTabManagerStore.setState({ activeTabId: tabB.id });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ends the export session on a tab change after a failed sign', async () => {
    const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
    const tabB = registerMechTab('mech-b', 'Timber Wolf Prime');
    useTabManagerStore.setState({ tabs: [tabA, tabB], activeTabId: tabA.id });
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        String(url).includes('/api/vault/sign')
          ? {
              ok: false,
              json: async () => ({ success: false, error: 'Bad password' }),
            }
          : { ok: true, json: async () => signedResponseBody },
      ),
    );

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    openExportMenuAndClickExport();
    const dialog = screen.getByRole('dialog');
    fireEvent.change(
      within(dialog).getByPlaceholderText('Enter your vault password'),
      { target: { value: 'wrong-pass' } },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));
    expect(await within(dialog).findByText('Bad password')).toBeInTheDocument();

    act(() => {
      useTabManagerStore.setState({ activeTabId: tabB.id });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  // W2.2-vaultsignpageleave: a sign whose dialog unmounts can't hand over its
  // bundle, so it must end as cancelled, never as a success.
  describe('when the export dialog unmounts mid-sign', () => {
    let releaseSign: () => void;

    beforeEach(() => {
      releaseSign = () => undefined;
      // Like the real fetch, the held sign rejects once its signal aborts.
      fetchMock.mockImplementation((url: string, init?: RequestInit) =>
        String(url).includes('/api/vault/sign')
          ? new Promise((resolve, reject) => {
              releaseSign = () =>
                resolve({ ok: true, json: async () => signedResponseBody });
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('Aborted', 'AbortError')),
              );
            })
          : Promise.resolve({ ok: true, json: async () => signedResponseBody }),
      );
    });

    async function startHeldSign(): Promise<void> {
      openExportMenuAndClickExport();
      const dialog = screen.getByRole('dialog');
      fireEvent.change(
        within(dialog).getByPlaceholderText('Enter your vault password'),
        { target: { value: 'vault-pass-123' } },
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Export' }));
      await waitFor(() => expect(signBodies()).toHaveLength(1));
      expect(
        within(dialog).getByRole('button', { name: 'Exporting...' }),
      ).toBeDisabled();
    }

    async function expectCancelledNotSucceeded(): Promise<void> {
      await act(async () => {
        releaseSign();
      });
      await waitFor(() => expect(mockShowToast).toHaveBeenCalled());
      expect(mockShowToast).toHaveBeenCalledTimes(1);
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'Export cancelled: you left the page before signing finished',
        variant: 'warning',
      });
    }

    it('cancels the sign when the customizer page unmounts', async () => {
      const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
      useTabManagerStore.setState({ tabs: [tabA], activeTabId: tabA.id });
      const { unmount } = render(
        <MultiUnitTabs>
          <div>Editor</div>
        </MultiUnitTabs>,
      );
      await startHeldSign();

      unmount();
      await expectCancelledNotSucceeded();
    });

    it('cancels the sign when every tab closes', async () => {
      const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
      useTabManagerStore.setState({ tabs: [tabA], activeTabId: tabA.id });
      render(
        <MultiUnitTabs>
          <div>Editor</div>
        </MultiUnitTabs>,
      );
      await startHeldSign();

      act(() => {
        useTabManagerStore.setState({ tabs: [], activeTabId: null });
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await expectCancelledNotSucceeded();
    });
  });

  it('disables Export when no store is registered for the active tab', () => {
    useTabManagerStore.setState({
      tabs: [
        {
          id: 'vehicle-tab-1',
          name: 'Demolisher',
          tonnage: 80,
          techBase: TechBase.INNER_SPHERE,
          unitType: UnitType.VEHICLE,
        },
      ],
      activeTabId: 'vehicle-tab-1',
    });

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Unit Actions' }));
    expect(
      screen.getByRole('button', { name: 'Export Active Unit' }),
    ).toBeDisabled();
  });

  // W2.2-selecttabmech: the real tab switch path, not a setState shortcut.
  it('keeps Export disabled on a vehicle tab reached through selectTab from a mech tab', () => {
    const mechTab = registerMechTab(
      '550e8400-e29b-41d4-a716-446655440020',
      'Atlas AS7-D',
    );
    const vehicleId = '550e8400-e29b-41d4-a716-446655440021';
    useTabManagerStore.setState({
      tabs: [
        mechTab,
        {
          id: vehicleId,
          name: 'Demolisher',
          tonnage: 80,
          techBase: TechBase.INNER_SPHERE,
          unitType: UnitType.VEHICLE,
        },
      ],
      activeTabId: mechTab.id,
    });

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );
    const exportButton = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Unit Actions' }));
      const button = screen.getByRole('button', { name: 'Export Active Unit' });
      fireEvent.click(screen.getByRole('button', { name: 'Unit Actions' }));
      return button;
    };
    expect(exportButton()).toBeEnabled();

    act(() => useTabManagerStore.getState().selectTab(vehicleId));
    expect(getUnitStore(vehicleId)).toBeUndefined();
    expect(exportButton()).toBeDisabled();

    act(() => useTabManagerStore.getState().selectTab(mechTab.id));
    expect(exportButton()).toBeEnabled();

    act(() => useTabManagerStore.getState().selectTab(vehicleId));
    expect(getUnitStore(vehicleId)).toBeUndefined();
    expect(exportButton()).toBeDisabled();
  });

  // canExport and openExportDialog share one owner: buildActiveUnitExportData.
  it('disables Export whenever the export builder returns null, even with a mech store', () => {
    const tabA = registerMechTab('mech-a', 'Atlas AS7-D');
    useTabManagerStore.setState({ tabs: [tabA], activeTabId: tabA.id });
    mockedBuildActiveUnitExportData.mockReturnValue(null);

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Unit Actions' }));
    expect(
      screen.getByRole('button', { name: 'Export Active Unit' }),
    ).toBeDisabled();
  });

  it('enables Export whenever the export builder returns data, even without a mech store', () => {
    useTabManagerStore.setState({
      tabs: [
        {
          id: 'vehicle-tab-1',
          name: 'Demolisher',
          tonnage: 80,
          techBase: TechBase.INNER_SPHERE,
          unitType: UnitType.VEHICLE,
        },
      ],
      activeTabId: 'vehicle-tab-1',
    });
    mockedBuildActiveUnitExportData.mockReturnValue({
      id: 'vehicle-tab-1',
      name: 'Demolisher',
      chassis: 'Demolisher',
      model: '',
      data: {},
    });

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    openExportMenuAndClickExport();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('mounts a fresh UnsavedChangesDialog instance for each close session (remount guard)', () => {
    const tabA = registerMechTab('dirty-a', 'Dirty Atlas', true);
    const tabB = registerMechTab('dirty-b', 'Dirty Timber Wolf', true);
    useTabManagerStore.setState({ tabs: [tabA, tabB], activeTabId: tabA.id });

    render(
      <MultiUnitTabs>
        <div>Editor</div>
      </MultiUnitTabs>,
    );

    // Open close dialog for A.
    fireEvent.click(screen.getByRole('button', { name: `Close ${tabA.name}` }));
    const dialogA = screen.getByRole('dialog');
    expect(within(dialogA).getByText(`Unit: ${tabA.name}`)).toBeVisible();
    const instanceA = lastOpenUnsavedInstanceId;
    expect(instanceA).not.toBeNull();

    // Cancel and open close dialog for B.
    fireEvent.click(within(dialogA).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: `Close ${tabB.name}` }));
    const dialogB = screen.getByRole('dialog');
    expect(within(dialogB).getByText(`Unit: ${tabB.name}`)).toBeVisible();
    const instanceB = lastOpenUnsavedInstanceId;
    expect(instanceB).not.toBe(instanceA);

    // Cancel and reopen for A again: closed key between opens forces a fresh instance.
    fireEvent.click(within(dialogB).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: `Close ${tabA.name}` }));
    const secondInstanceA = lastOpenUnsavedInstanceId;
    expect(secondInstanceA).not.toBe(instanceA);
    expect(secondInstanceA).not.toBe(instanceB);
  });
});
