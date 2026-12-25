import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { TabContentProps } from '../DesktopSettingsDialog.tabs';
import type {
  IElectronAPI,
  IExportDataResult,
  IImportInspection,
} from '../useElectron';

import { DataTab } from '../DesktopSettingsDialog.tabs';

const mockCapture = jest.fn();
jest.mock('@/services/persistence/cutover/browser', () => ({
  captureBrowserStores: (...args: unknown[]) => mockCapture(...args),
  serializeBrowserSnapshot: (snapshot: unknown) => JSON.stringify(snapshot),
  readImportableSnapshot: () => ({
    localStorage: { entries: [] },
    databases: [],
  }),
}));

function show(result: IExportDataResult) {
  const exportData = jest
    .fn<Promise<IExportDataResult>, [string]>()
    .mockResolvedValue(result);
  const api: Partial<IElectronAPI> = { exportData };
  render(<DataTab {...({ api } as TabContentProps)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export Data' }));
  return exportData;
}

describe('Export Data', () => {
  beforeEach(() => {
    mockCapture.mockResolvedValue({ ok: true, snapshot: { units: ['atlas'] } });
  });

  it('sends what the page stores and says where the file is and what it lacks', async () => {
    const exportData = show({
      status: 'saved',
      filePath: '/home/pilot/mine.zip',
      leftOut: ['Share link codes'],
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your data was saved to /home/pilot/mine.zip',
    );
    expect(screen.getByText('Share link codes')).toBeInTheDocument();
    expect(exportData).toHaveBeenCalledWith('{"units":["atlas"]}');
  });

  it('claims nothing after a cancelled save dialog', async () => {
    show({ status: 'cancelled' });
    expect(
      await screen.findByRole('button', { name: 'Export Data' }),
    ).toBeEnabled();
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
    const exportData = show({ status: 'cancelled' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mekstation/pilots could not be read: unsupported Blob',
    );
    expect(exportData).not.toHaveBeenCalled();
  });
});

describe('Import Data', () => {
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
    mockCapture.mockResolvedValue({ ok: true, snapshot: { now: true } });
    const api = {
      inspectImport: jest.fn(async () => inspection),
      applyImport: jest.fn(async () => ({ status: 'restarting' as const })),
      cancelImport: jest.fn(async () => undefined),
    };
    render(<DataTab {...({ api } as unknown as TabContentProps)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import Data' }));
    return api;
  }

  const ready: IImportInspection = {
    status: 'ready',
    fileName: 'mine.zip',
    appVersion: '1.0.0',
    exportedAt: '2026-12-23T00:00:00.000Z',
    browserData: '{}',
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
    expect(api.applyImport).not.toHaveBeenCalled();
    expect(
      screen.getByText(/every MekStation window closes/),
    ).toBeInTheDocument();

    // Another window can write between the review and the answer.
    mockCapture.mockResolvedValue({ ok: true, snapshot: { later: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace Everything' }));
    await waitFor(() =>
      expect(api.applyImport).toHaveBeenCalledWith('{"later":true}'),
    );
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
      'Nothing was imported. The file is damaged.',
    );
  });
});
