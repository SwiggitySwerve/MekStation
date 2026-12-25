/**
 * Version History Repository Tests
 *
 * Comprehensive tests for the VersionHistoryRepository class
 * covering all CRUD operations and query methods.
 */

import type { ShareableContentType } from '@/types/vault';

import {
  VersionHistoryRepository,
  getVersionHistoryRepository,
  resetVersionHistoryRepository,
} from '../VersionHistoryRepository';

// =============================================================================
// Mock Setup
// =============================================================================

// Mock statement results
const createMockStatement = (returnValue?: unknown, changes = 0) => ({
  run: jest.fn().mockReturnValue({ changes }),
  get: jest.fn().mockReturnValue(returnValue),
  all: jest.fn().mockReturnValue(returnValue ?? []),
});

// Mock database object
const mockDb = {
  exec: jest.fn(),
  prepare: jest.fn(),
};

// Mock SQLite service
const mockSQLiteService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  getDatabase: jest.fn().mockReturnValue(mockDb),
};

// Mock the persistence module
jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => mockSQLiteService,
}));

// =============================================================================
// Test Data
// =============================================================================

const TEST_CONTENT_TYPE: ShareableContentType = 'unit';
const TEST_ITEM_ID = 'unit-atlas-1';
const TEST_CONTENT = JSON.stringify({
  name: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
});
const TEST_CONTENT_HASH = 'abc123hash';
const TEST_CREATED_BY = 'local';
const TEST_MESSAGE = 'Initial save';

// =============================================================================
// Tests
// =============================================================================

describe('VersionHistoryRepository', () => {
  let repository: VersionHistoryRepository;

  beforeEach(() => {
    // Reset mocks
    jest.clearAllMocks();
    resetVersionHistoryRepository();

    // Create fresh repository instance
    repository = new VersionHistoryRepository();
  });

  // ===========================================================================
  // Initialization
  // ===========================================================================

  describe('getLatestVersion', () => {
    it('should return the highest version number', async () => {
      const mockRow = {
        id: 'ver-5',
        content_type: 'unit',
        item_id: TEST_ITEM_ID,
        version: 5,
        content_hash: 'hash5',
        content: '{"v":5}',
        created_at: '2024-01-05T00:00:00Z',
        created_by: 'local',
        message: 'Latest',
        size_bytes: 10,
      };

      mockDb.prepare.mockReturnValue(createMockStatement(mockRow));

      const latest = await repository.getLatestVersion(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(latest).toBeDefined();
      expect(latest?.version).toBe(5);
      expect(latest?.message).toBe('Latest');
    });

    it('should return null when no versions exist', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement(undefined));

      const latest = await repository.getLatestVersion(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(latest).toBeNull();
    });
  });

  describe('getVersionById', () => {
    it('should return version when found by ID', async () => {
      const mockRow = {
        id: 'ver-abc123',
        content_type: 'pilot',
        item_id: 'pilot-1',
        version: 3,
        content_hash: 'hashxyz',
        content: '{"name":"Kerensky"}',
        created_at: '2024-01-15T00:00:00Z',
        created_by: 'sync-peer-1',
        message: 'Synced from peer',
        size_bytes: 25,
      };

      mockDb.prepare.mockReturnValue(createMockStatement(mockRow));

      const version = await repository.getVersionById('ver-abc123');

      expect(version).toBeDefined();
      expect(version?.id).toBe('ver-abc123');
      expect(version?.contentType).toBe('pilot');
    });

    it('should return null when ID not found', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement(undefined));

      const version = await repository.getVersionById('non-existent-id');

      expect(version).toBeNull();
    });
  });

  describe('getCurrentVersionNumber', () => {
    it('should return current max version number', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement({ max_version: 7 }));

      const versionNum = await repository.getCurrentVersionNumber(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(versionNum).toBe(7);
    });

    it('should return 0 when no versions exist', async () => {
      mockDb.prepare.mockReturnValue(
        createMockStatement({ max_version: null }),
      );

      const versionNum = await repository.getCurrentVersionNumber(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(versionNum).toBe(0);
    });
  });

  describe('getVersionCount', () => {
    it('should return count of versions for item', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement({ count: 12 }));

      const count = await repository.getVersionCount(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(count).toBe(12);
    });

    it('should return 0 when no versions exist', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement({ count: 0 }));

      const count = await repository.getVersionCount(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(count).toBe(0);
    });
  });

  describe('getStorageUsed', () => {
    it('should return total storage in bytes', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement({ total: 15000 }));

      const storage = await repository.getStorageUsed(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(storage).toBe(15000);
    });

    it('should return 0 when no versions exist', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement({ total: null }));

      const storage = await repository.getStorageUsed(
        TEST_ITEM_ID,
        TEST_CONTENT_TYPE,
      );

      expect(storage).toBe(0);
    });
  });

  describe('deleteVersion', () => {
    it('should return true when version is deleted', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement(undefined, 1));

      const result = await repository.deleteVersion('ver-123');

      expect(result).toBe(true);
    });

    it('should return false when version does not exist', async () => {
      mockDb.prepare.mockReturnValue(createMockStatement(undefined, 0));

      const result = await repository.deleteVersion('non-existent');

      expect(result).toBe(false);
    });
  });

  describe('Singleton Functions', () => {
    beforeEach(() => {
      resetVersionHistoryRepository();
    });

    it('getVersionHistoryRepository should return singleton instance', () => {
      const instance1 = getVersionHistoryRepository();
      const instance2 = getVersionHistoryRepository();

      expect(instance1).toBe(instance2);
    });

    it('resetVersionHistoryRepository should clear singleton', () => {
      const instance1 = getVersionHistoryRepository();
      resetVersionHistoryRepository();
      const instance2 = getVersionHistoryRepository();

      expect(instance1).not.toBe(instance2);
    });
  });

  describe('Content Type Isolation', () => {
    it('should isolate versions by content type', async () => {
      const stmt = createMockStatement([]);
      mockDb.prepare.mockReturnValue(stmt);

      await repository.getVersions('item-1', 'unit');
      await repository.getVersions('item-1', 'pilot');

      // Verify different content types are queried separately
      expect(stmt.all).toHaveBeenNthCalledWith(1, 'item-1', 'unit', 50);
      expect(stmt.all).toHaveBeenNthCalledWith(2, 'item-1', 'pilot', 50);
    });
  });
});
