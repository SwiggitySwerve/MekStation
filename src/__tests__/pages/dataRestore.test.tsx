/**
 * The desktop restore page writes the imported browser storage and reports
 * how it went, so the app can keep or undo the import.
 */
import { render, waitFor } from '@testing-library/react';
import React from 'react';

import DataRestorePage from '@/pages/data-restore';

const mockReplace = jest.fn();
const mockRead = jest.fn();
jest.mock('@/services/persistence/cutover/browser', () => ({
  replaceBrowserStores: (...args: unknown[]) => mockReplace(...args),
  readImportableSnapshot: (text: string) => mockRead(text),
}));

function show(pending: string | null) {
  const api = {
    getPendingPageData: jest.fn(async () => pending),
    finishPageData: jest.fn(async (_error: string | null) => undefined),
  };
  window.electronAPI = api as unknown as typeof window.electronAPI;
  render(<DataRestorePage />);
  return api;
}

describe('data restore page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRead.mockReturnValue('snapshot');
  });
  afterEach(() => {
    delete window.electronAPI;
  });

  it('writes the pending data and reports success', async () => {
    const api = show('text');
    await waitFor(() => expect(api.finishPageData).toHaveBeenCalledWith(null));
    expect(mockRead).toHaveBeenCalledWith('text');
    expect(mockReplace).toHaveBeenCalledWith('snapshot', expect.anything());
  });

  it('reports why the data could not be written', async () => {
    mockReplace.mockRejectedValueOnce(new Error('Storage is full'));
    const api = show('text');
    await waitFor(() =>
      expect(api.finishPageData).toHaveBeenCalledWith('Storage is full'),
    );
    expect(api.finishPageData).toHaveBeenCalledTimes(1);
  });
});
