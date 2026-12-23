import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { TabContentProps } from '../DesktopSettingsDialog.tabs';
import type { IElectronAPI, IExportDataResult } from '../useElectron';

import { DataTab } from '../DesktopSettingsDialog.tabs';

const mockCapture = jest.fn();
jest.mock('@/services/persistence/cutover/browser', () => ({
  captureBrowserStores: (...args: unknown[]) => mockCapture(...args),
  serializeBrowserSnapshot: (snapshot: unknown) => JSON.stringify(snapshot),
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

  it('says that the file cannot be imported yet', () => {
    show({ status: 'cancelled' });
    expect(
      screen.getByText(/MekStation cannot import this file back yet\./),
    ).toBeInTheDocument();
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
