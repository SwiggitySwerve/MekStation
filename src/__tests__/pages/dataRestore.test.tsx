/**
 * The desktop restore page writes the imported browser storage and reports
 * how it went, so the app can keep or undo the import.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import DataRestorePage from '@/pages/data-restore';

const mockReplace = jest.fn();
jest.mock('@/services/persistence/cutover/browser', () => ({
  replaceBrowserStores: (...args: unknown[]) => mockReplace(...args),
}));

const PENDING = new Uint8Array([1, 2, 3, 4]);

function show() {
  const api = {
    getPendingPageData: jest.fn(async () => PENDING.length),
    readPageData: jest.fn(async (at: number) => PENDING.slice(at, at + 2)),
    finishPageData: jest.fn(async (_error: string | null) => undefined),
  };
  window.electronAPI = api as unknown as typeof window.electronAPI;
  render(<DataRestorePage />);
  return api;
}

describe('data restore page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterEach(() => {
    delete window.electronAPI;
  });

  it('writes the pending data, says how far it is and reports success', async () => {
    let finish!: () => void;
    const seen: number[] = [];
    mockReplace.mockImplementationOnce(
      async (source: (at: number) => Promise<Uint8Array>) => {
        for (const at of [0, 2]) seen.push(...(await source(at)));
        await new Promise<void>((resolve) => (finish = resolve));
      },
    );
    const api = show();
    // Read once to check it; writing it is the second half.
    await waitFor(() =>
      expect(
        screen.getByRole('progressbar').getAttribute('aria-valuenow'),
      ).toBe('50'),
    );
    expect(
      screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent),
    ).toEqual(['Importing Your Data']);
    expect(seen).toEqual([...PENDING]);
    expect(api.finishPageData).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(api.finishPageData).toHaveBeenCalledWith(null));
  });

  it('says so when the app cannot note how it went', async () => {
    const api = show();
    api.finishPageData.mockRejectedValue(new Error('ENOSPC'));
    const close = jest.spyOn(window, 'close').mockImplementation(() => {});
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Your earlier data is kept. MekStation goes on with the import at its next start.',
    );
    expect(
      screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent),
    ).toEqual(['The Import Is Not Finished']);
    fireEvent.click(screen.getByRole('button', { name: 'Close MekStation' }));
    expect(close).toHaveBeenCalled();
  });

  it('reports why the data could not be written', async () => {
    mockReplace.mockRejectedValueOnce(new Error('Storage is full'));
    const api = show();
    await waitFor(() =>
      expect(api.finishPageData).toHaveBeenCalledWith('Storage is full'),
    );
    expect(api.finishPageData).toHaveBeenCalledTimes(1);
  });
});
