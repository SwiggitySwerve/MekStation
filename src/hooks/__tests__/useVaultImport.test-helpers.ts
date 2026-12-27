import type { IImportConflict, IImportHandlers } from '@/types/vault';

import {
  importFromString,
  previewBundle,
  readBundleFromFile,
  validateBundleFile,
} from '@/services/vault/ImportService';

import { createMockBundle } from './vaultBundle.test-helpers';

jest.mock('@/services/vault/ImportService');

export const mockImportFromString = importFromString as jest.MockedFunction<
  typeof importFromString
>;
export const mockReadBundleFromFile = readBundleFromFile as jest.MockedFunction<
  typeof readBundleFromFile
>;
export const mockValidateBundleFile = validateBundleFile as jest.MockedFunction<
  typeof validateBundleFile
>;
export const mockPreviewBundle = previewBundle as jest.MockedFunction<
  typeof previewBundle
>;

export const createMockFile = (name: string): File =>
  new File(['test content'], name, { type: 'application/json' });

export const createMockHandlers = <T>(): IImportHandlers<T> => ({
  checkExists: jest.fn().mockResolvedValue(false),
  checkNameConflict: jest.fn().mockResolvedValue(null),
  save: jest.fn().mockResolvedValue('new-id'),
});

export const createMockConflict = (
  resolution: IImportConflict['resolution'] = 'skip',
): IImportConflict => ({
  contentType: 'unit',
  bundleItemId: 'unit-1',
  bundleItemName: 'Test Unit',
  existingItemId: 'existing-1',
  existingItemName: 'Existing Unit',
  resolution,
});

export const mockBundleContent = JSON.stringify(createMockBundle());

export const setupVaultImportTest = () => {
  jest.clearAllMocks();
  mockValidateBundleFile.mockReturnValue(null);
  mockReadBundleFromFile.mockResolvedValue(mockBundleContent);
  mockPreviewBundle.mockResolvedValue({
    valid: true,
    metadata: createMockBundle().metadata,
    itemCount: 1,
  });
  mockImportFromString.mockResolvedValue({
    success: true,
    data: {
      importedCount: 1,
      skippedCount: 0,
      replacedCount: 0,
    },
  });
};
