import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IImportHandlers, IImportResult } from '@/types/vault';

import {
  importFromString,
  previewBundle,
  readBundleFromFile,
  validateBundleFile,
} from '@/services/vault/ImportService';

import { ImportDialog } from '../ImportDialog';

jest.mock('@/services/vault/ImportService');

const answer = (
  importedCount: number,
  conflicts?: string[],
): IImportResult => ({
  success: true,
  data: {
    importedCount,
    skippedCount: 0,
    replacedCount: 0,
    signatureValid: true,
    conflicts: conflicts?.map((name) => ({
      contentType: 'unit',
      bundleItemId: name,
      bundleItemName: name,
      existingItemId: name,
      existingItemName: name,
      resolution: 'skip',
    })),
  },
});

const completed = jest.fn();

/** A parent that closes the dialog once an import is finished. */
function Parent(): React.ReactElement {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <button onClick={() => setIsOpen(true)}>Open Again</button>
      <ImportDialog
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        handlers={{} as IImportHandlers<unknown>}
        onImportComplete={(count) => {
          completed(count);
          setIsOpen(false);
        }}
      />
    </>
  );
}

const startImport = async (): Promise<void> => {
  const input = document.querySelector('input[type="file"]')!;
  fireEvent.change(input, {
    target: { files: [new File(['{}'], 'a.mekbundle')] },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(validateBundleFile).mockReturnValue(null);
  jest.mocked(readBundleFromFile).mockResolvedValue('{}');
  jest.mocked(previewBundle).mockResolvedValue({
    valid: true,
    itemCount: 1,
    metadata: {
      contentType: 'unit',
      author: { displayName: 'Author' },
    } as never,
  });
});

it('asks how to resolve a conflict before it reports the import done', async () => {
  jest
    .mocked(importFromString)
    .mockResolvedValueOnce(answer(0, ['Atlas']))
    .mockResolvedValueOnce(answer(1));
  render(<Parent />);
  await startImport();

  await screen.findByText(/1 conflict found/);
  expect(completed).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Apply & Import' }));
  await screen.findByRole('button', { name: 'Open Again' });
  expect(completed).toHaveBeenCalledWith(1);
});

it('starts at the file picker when reopened after an import', async () => {
  jest.mocked(importFromString).mockResolvedValue(answer(1));
  render(<Parent />);
  await startImport();
  await screen.findByRole('button', { name: 'Open Again' });
  expect(completed).toHaveBeenCalledWith(1);

  fireEvent.click(screen.getByRole('button', { name: 'Open Again' }));

  expect(screen.getByText('Drop a .mekbundle file here')).toBeInTheDocument();
  expect(screen.queryByText('Import Complete')).not.toBeInTheDocument();
});
