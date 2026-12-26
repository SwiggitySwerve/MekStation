import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type { TabContentProps } from '../DesktopSettingsDialog.tabs';
import type {
  IElectronAPI,
  IExportDataResult,
  IImportInspection,
  IPageDataResult,
  IPageDataStart,
} from '../useElectron';

import { DataTab } from '../DesktopSettingsDialog.tabs';

interface ICaptureCall {
  readonly write: (part: string) => Promise<void>;
  readonly onProgress: (records: number) => void;
}

const RUNNING =
  'An export or import is already running. Try again when it is done.';

const mockCapture = jest.fn();
const mockRead = jest.fn();
jest.mock('@/services/persistence/cutover/browser', () => ({
  captureBrowserStores: (_: unknown, options: ICaptureCall) =>
    mockCapture(options),
  countBrowserRecords: async () => 200,
  readBrowserSnapshot: (source: (at: number) => Promise<Uint8Array>) =>
    mockRead(source),
}));

/** The desktop side: keeps the parts and says what an export would hold. */
function pageData() {
  let parts: string[] | null = null;
  return {
    sent: () => parts?.join('') ?? null,
    api: {
      beginPageData: jest.fn(async (): Promise<IPageDataStart> => {
        parts = [];
        return { success: true };
      }),
      addPageData: jest.fn(async (part: string): Promise<IPageDataResult> => {
        parts?.push(part);
        return { success: true };
      }),
      dropPageData: jest.fn(async () => {
        parts = null;
      }),
    },
  };
}

function captures(...parts: readonly string[]) {
  return async ({ write }: ICaptureCall) => {
    for (const part of parts) await write(part);
    return { ok: true };
  };
}

function show(result: IExportDataResult, page = pageData()) {
  const exported: (string | null)[] = [];
  const exportData = jest.fn(async () => {
    exported.push(page.sent());
    return result;
  });
  const api: Partial<IElectronAPI> = { ...page.api, exportData };
  render(<DataTab {...({ api } as TabContentProps)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export Data' }));
  return { exported, exportData, page };
}

describe('Export Data', () => {
  beforeEach(() => {
    mockCapture.mockImplementation(captures('{"units":', '["atlas"]}'));
  });

  it('sends what the page stores and says where the file is and what it lacks', async () => {
    const { exported } = show({
      status: 'saved',
      filePath: '/home/pilot/mine.zip',
      leftOut: ['Share link codes'],
    });
    expect(
      await screen.findByText('Your data was saved to /home/pilot/mine.zip'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/hidden information is left out until it is over/),
    ).toBeInTheDocument();
    // The list of what is not in the file is there to open, not in the way.
    const leftOut = screen.getByText('Share link codes').closest('details');
    expect(leftOut).not.toHaveAttribute('open');
    expect(screen.getByRole('status')).not.toContainElement(leftOut);
    expect(exported).toEqual(['{"units":["atlas"]}']);
  });

  it('claims nothing after a cancelled save dialog', async () => {
    show({ status: 'cancelled' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Export Data' })).toBeEnabled(),
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows why an export failed', async () => {
    show({ status: 'failed', error: 'The disk is full.' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The export failed. The disk is full.',
    );
  });

  it('exports nothing when stored page data cannot be read', async () => {
    mockCapture.mockResolvedValue({
      ok: false,
      refusals: [{ location: 'mekstation/pilots', detail: 'unsupported Blob' }],
    });
    const { exportData, page } = show({ status: 'cancelled' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mekstation/pilots could not be read: unsupported Blob',
    );
    expect(exportData).not.toHaveBeenCalled();
    expect(page.api.dropPageData).toHaveBeenCalled();
  });

  it('says how far it is while a long history is read', async () => {
    let finish!: () => void;
    mockCapture.mockImplementation(async ({ onProgress }: ICaptureCall) => {
      onProgress(90);
      await new Promise<void>((resolve) => (finish = resolve));
      return { ok: true };
    });
    show({ status: 'cancelled' });
    expect(
      await screen.findByText('Reading your data: 45%'),
    ).toBeInTheDocument();
    for (const name of ['Export Data', 'Import Data']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(/Reading your data: 45%/);
    }
    expect(
      screen.getByText('You can close this. The export continues.'),
    ).toBeInTheDocument();
    finish();
    await waitFor(() =>
      expect(screen.queryByRole('status')).not.toBeInTheDocument(),
    );
  });

  it('waits its turn while another export or import runs', async () => {
    const page = pageData();
    page.api.beginPageData.mockResolvedValue({ busy: true });
    const { exportData } = show({ status: 'cancelled' }, page);
    expect((await screen.findByText(RUNNING)).closest('[role]')).toHaveRole(
      'status',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(page.api.addPageData).not.toHaveBeenCalled();
    expect(page.api.dropPageData).not.toHaveBeenCalled();
    expect(exportData).not.toHaveBeenCalled();
  });

  it('exports nothing when a part could not be stored', async () => {
    const page = pageData();
    page.api.addPageData.mockResolvedValue({
      success: false,
      error: 'The disk is full.',
    });
    const { exportData } = show({ status: 'cancelled' }, page);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The export failed. The disk is full.',
    );
    expect(exportData).not.toHaveBeenCalled();
  });
});

describe('Import Data', () => {
  // jsdom has no modal dialogs.
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  const counts = {
    customUnits: 1,
    campaigns: 2,
    pilots: 0,
    forces: 0,
    encounters: 0,
    matches: 0,
    replays: 3,
  };

  function open(inspection: IImportInspection) {
    mockCapture.mockImplementation(captures('{"now":true}'));
    mockRead.mockImplementation(async () => ({ records: 7 }));
    const page = pageData();
    const applied: (string | null)[] = [];
    const api = {
      ...page.api,
      applied,
      readPageData: jest.fn(async (at: number) =>
        new Uint8Array(100).slice(at, at + 50),
      ),
      inspectImport: jest.fn(async () => inspection),
      applyImport: jest.fn(async () => {
        applied.push(page.sent());
        return { status: 'restarting' as const };
      }),
      cancelImport: jest.fn(async () => undefined),
    };
    const { unmount } = render(
      <DataTab {...({ api } as unknown as TabContentProps)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Import Data' }));
    return Object.assign(api, { close: unmount });
  }

  const ready: IImportInspection = {
    status: 'ready',
    fileName: 'mine.zip',
    appVersion: '1.0.0',
    exportedAt: '2026-12-23T00:00:00.000Z',
    pageDataSize: 100,
    incoming: counts,
    current: { ...counts, campaigns: 5 },
    soloCampaigns: 0,
  };

  it('says that replays stay when the file holds none', async () => {
    open({
      ...ready,
      incoming: { ...counts, replays: 0 },
      current: { ...counts, replays: 4 },
    });
    expect(
      await screen.findByRole('row', { name: 'Replays 0 4' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/ones on this computer stay/)).toBeInTheDocument();
  });

  it('shows both sides and replaces only when told to', async () => {
    const api = open(ready);
    expect(
      await screen.findByRole('row', { name: 'Campaigns 2 5' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('row', {
        name: 'Battle Log and Settings Entries 7 200',
      }),
    ).toBeInTheDocument();
    expect(api.applyImport).not.toHaveBeenCalled();
    expect(
      screen.getByText(/every MekStation window closes/),
    ).toBeInTheDocument();

    // Another window can write between the review and the answer.
    mockCapture.mockImplementation(captures('{"later":true}'));
    fireEvent.click(screen.getByRole('button', { name: 'Replace Everything' }));
    await waitFor(() => expect(api.applied).toEqual(['{"later":true}']));
  });

  it('says before the import that solo campaigns go separate ways', async () => {
    const api = open({ ...ready, soloCampaigns: 2 });
    expect(
      await screen.findByText(/play on this computer after the import: 2/),
    ).toHaveTextContent(
      'both computers keep a copy. From then on the copies go separate ways',
    );
    expect(api.applyImport).not.toHaveBeenCalled();
  });

  it('says nothing about solo campaigns when the file has none', async () => {
    open(ready);
    await screen.findByRole('table');
    expect(screen.queryByText(/separate ways/)).not.toBeInTheDocument();
  });

  it('asks in a dialog of its own, with one row of actions', async () => {
    open(ready);
    const question = await screen.findByRole('dialog', {
      name: 'Replace Your Data?',
    });
    const actions = within(question)
      .getAllByRole('button')
      .map((button) => button.textContent)
      .filter(Boolean);
    expect(actions).toEqual(['Cancel', 'Replace Everything']);
  });

  it('drops the file when the player cancels', async () => {
    const api = open(ready);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.cancelImport).toHaveBeenCalled();
    expect(api.applyImport).not.toHaveBeenCalled();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows why a file was refused', async () => {
    open({ status: 'failed', error: 'The file is damaged.' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nothing was imported. The file is damaged. Your data is as it was. Try again, or choose another export file.',
    );
  });

  it('says how far the check of the file is, and drops a damaged one', async () => {
    let finish!: () => void;
    mockRead.mockReset();
    const api = open(ready);
    mockRead.mockImplementation(
      async (source: (at: number) => Promise<Uint8Array>) => {
        await source(0);
        await new Promise<void>((resolve) => (finish = resolve));
        throw new Error('The page data in the file is damaged.');
      },
    );
    expect(
      await screen.findByText('Checking the file: 50%'),
    ).toBeInTheDocument();
    for (const name of ['Export Data', 'Import Data']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(/Checking the file: 50%/);
    }
    finish();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nothing was imported. The page data in the file is damaged.',
    );
    expect(api.cancelImport).toHaveBeenCalled();
  });

  it('drops the file when the dialog closes during its check, but not once the backup runs', async () => {
    const reading = open(ready);
    mockRead.mockImplementation(
      async (source: (at: number) => Promise<Uint8Array>) => {
        await source(0);
        return new Promise(() => {});
      },
    );
    expect(
      await screen.findByText('Closing this cancels the import.'),
    ).toBeInTheDocument();
    expect(reading.cancelImport).not.toHaveBeenCalled();
    reading.close();
    expect(reading.cancelImport).toHaveBeenCalledTimes(1);

    const replacing = open(ready);
    replacing.addPageData.mockReturnValue(new Promise(() => {}));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Replace Everything' }),
    );
    expect(
      await screen.findByText(
        'You can close this. The import continues, then MekStation restarts.',
      ),
    ).toBeInTheDocument();
    replacing.close();
    expect(replacing.cancelImport).not.toHaveBeenCalled();
  });

  it('waits its turn while another export or import runs', async () => {
    const early = open({ status: 'busy' });
    expect((await screen.findByText(RUNNING)).closest('[role]')).toHaveRole(
      'status',
    );
    early.close();

    const late = open(ready);
    late.beginPageData.mockResolvedValue({ busy: true });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Replace Everything' }),
    );
    expect((await screen.findByText(RUNNING)).closest('[role]')).toHaveRole(
      'status',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(late.applyImport).not.toHaveBeenCalled();
  });

  it('changes nothing when the backup cannot be written', async () => {
    const api = open(ready);
    api.addPageData.mockResolvedValue({
      success: false,
      error: 'The disk is full.',
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Replace Everything' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nothing was imported. The disk is full.',
    );
    expect(api.applyImport).not.toHaveBeenCalled();
  });
});
