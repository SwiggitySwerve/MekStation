import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import type {
  IElectronAPI,
  IRecentFile,
  PageMenuCommand,
} from '@/components/settings/useElectron';

import { loadUnitIntoTab } from '@/components/customizer/tabs/useMultiUnitTabsController.helpers';
import { useNativeDialogStub } from '@/components/multiplayer/__tests__/nativeDialog.test-support';
import { findLibraryEntry } from '@/components/units/findLibraryEntry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

import { DesktopBridge } from '../DesktopBridge';
import { usePageMenuCommand } from '../pageMenuCommands';

useNativeDialogStub();

const mockPush = jest.fn();
const mockShowToast = jest.fn();
jest.mock('next/router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));
jest.mock('@/components/units/findLibraryEntry', () => ({
  findLibraryEntry: jest.fn(),
}));
jest.mock(
  '@/components/customizer/tabs/useMultiUnitTabsController.helpers',
  () => ({ hydrateTabs: async () => undefined, loadUnitIntoTab: jest.fn() }),
);
jest.mock('@/components/units/UnitImportDialog', () => ({
  UNIT_IMPORTED_EVENT: 'mekstation:unit-imported',
  UnitImportDialog: ({ initialFiles }: { initialFiles: readonly File[] }) => (
    <p>Import: {initialFiles.map((file) => file.name).join() || 'none'}</p>
  ),
}));

const RECENT = 'canonical:battlemechs:atlas-as7-d';

function Command({
  command,
  enabled = true,
  run,
}: {
  command: PageMenuCommand;
  enabled?: boolean;
  run: () => void;
}) {
  usePageMenuCommand(command, enabled, run);
  return null;
}

function desktop(recents: readonly Partial<IRecentFile>[] = []) {
  let menu: (command: PageMenuCommand) => void = () => undefined;
  let openUnit: (id: string) => void = () => undefined;
  const api = {
    getRecentFiles: jest.fn(async () => recents),
    onMenuCommand: jest.fn((callback: typeof menu) => {
      menu = callback;
    }),
    onOpenUnit: jest.fn((callback: typeof openUnit) => {
      openUnit = callback;
    }),
    removeAllListeners: jest.fn(),
    removeRecentFile: jest.fn(async () => ({ success: true })),
    setPageMenuCommands: jest.fn(),
  };
  return {
    api,
    // Only the entries above are used by the bridge.
    bridge: <DesktopBridge api={api as unknown as IElectronAPI} />,
    menu: (command: PageMenuCommand) => act(() => menu(command)),
    openUnit: (id: string) => act(async () => openUnit(id)),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  document.body.innerHTML = '';
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
});

it('offers what the page can do now and runs it', () => {
  const save = jest.fn();
  const { api, bridge, menu } = desktop();
  const page = (enabled: boolean) => (
    <>
      {bridge}
      <Command command="file:save" enabled={enabled} run={save} />
    </>
  );
  const { rerender } = render(page(false));
  expect(new Set(api.setPageMenuCommands.mock.lastCall?.[0])).toEqual(
    new Set(['file:new', 'file:open', 'file:import']),
  );
  menu('file:save');
  expect(save).not.toHaveBeenCalled();

  rerender(page(true));
  expect(api.setPageMenuCommands.mock.lastCall?.[0]).toContain('file:save');
  menu('file:save');
  expect(save).toHaveBeenCalledTimes(1);

  rerender(page(false));
  expect(api.setPageMenuCommands.mock.lastCall?.[0]).not.toContain('file:save');
});

it('opens the customizer first when another page is showing', () => {
  const create = jest.fn();
  const { bridge, menu } = desktop();
  const { rerender } = render(bridge);

  menu('file:new');
  expect(mockPush).toHaveBeenCalledWith('/customizer');

  rerender(
    <>
      {bridge}
      <Command command="file:new" run={create} />
    </>,
  );
  expect(create).toHaveBeenCalledTimes(1);
});

it('leaves an open dialog alone', () => {
  const { bridge, menu } = desktop();
  render(
    <>
      {bridge}
      <div aria-modal="true" />
    </>,
  );
  menu('file:import');
  expect(screen.queryByText(/^Import:/)).not.toBeInTheDocument();
});

it('opens Import Unit with a file dropped anywhere on the window', () => {
  render(desktop().bridge);
  const file = new File(['chassis:Atlas'], 'Atlas AS7-D.mtf');
  const dataTransfer = { files: [file], types: ['Files'] };

  const over = createEvent.dragOver(document.body, { dataTransfer });
  fireEvent(document.body, over);
  expect(over.defaultPrevented).toBe(true);
  fireEvent.drop(document.body, { dataTransfer });

  expect(screen.getByText('Import: Atlas AS7-D.mtf')).toBeInTheDocument();
});

it('leaves drags inside the page alone', () => {
  render(desktop().bridge);
  const over = createEvent.dragOver(document.body, {
    dataTransfer: { files: [], types: ['text/plain'] },
  });
  fireEvent(document.body, over);
  expect(over.defaultPrevented).toBe(false);
});

it('returns to the tab a recent unit is still open in', async () => {
  const { bridge, openUnit } = desktop([{ id: RECENT, path: 'tab-1' }]);
  useTabManagerStore.setState({ tabs: [{ id: 'tab-1' } as never] });
  render(bridge);

  await openUnit(RECENT);

  expect(mockPush).toHaveBeenCalledWith('/customizer/tab-1');
  expect(loadUnitIntoTab).not.toHaveBeenCalled();
});

it('loads a recent unit that is no longer open', async () => {
  const unit = { id: 'atlas-as7-d', chassis: 'Atlas' };
  jest.mocked(findLibraryEntry).mockResolvedValue(unit as never);
  const { bridge, openUnit } = desktop([{ id: RECENT, path: 'closed' }]);
  render(bridge);

  await openUnit(RECENT);

  expect(findLibraryEntry).toHaveBeenCalledWith({
    source: 'canonical',
    id: 'atlas-as7-d',
    family: 'battlemechs',
  });
  expect(loadUnitIntoTab).toHaveBeenCalledWith(
    expect.objectContaining({ unit, source: 'canonical' }),
  );
});

it('drops a recent unit that left the library, but not on a failed read', async () => {
  const { api, bridge, openUnit } = desktop();
  render(bridge);

  jest.mocked(findLibraryEntry).mockRejectedValueOnce(new Error('offline'));
  await openUnit(RECENT);
  expect(api.removeRecentFile).not.toHaveBeenCalled();
  expect(mockShowToast).toHaveBeenCalledTimes(1);

  jest.mocked(findLibraryEntry).mockResolvedValueOnce(undefined);
  await openUnit(RECENT);
  expect(api.removeRecentFile).toHaveBeenCalledWith(RECENT);
  expect(mockShowToast).toHaveBeenLastCalledWith({
    message: 'That unit is no longer in the library.',
    variant: 'error',
  });
});
