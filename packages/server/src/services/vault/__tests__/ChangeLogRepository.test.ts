/**
 * Change Log Repository Tests
 *
 * Comprehensive tests for the ChangeLogRepository class covering
 * all CRUD operations, conflict management, and query methods.
 */

import type { ChangeType, ShareableContentType } from '@/types/vault';

import { ChangeLogRepository } from '../ChangeLogRepository';
import {
  createMockStoredEntry,
  freshRepository,
  mockDb,
  mockRecordStatements,
  mockSQLiteService,
  mockUUID,
  type MockStatement,
} from './changeLogRepository.test-helpers';

jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => mockSQLiteService,
}));

describe('ChangeLogRepository', () => {
  let repository: ChangeLogRepository;
  let mockStatement: MockStatement;

  beforeEach(() => {
    ({ repository, mockStatement } = freshRepository());
  });

  // ===========================================================================
  // Initialization
  // ===========================================================================

  describe('initialize', () => {
    it('should create change log and conflict tables on first call', async () => {
      await repository.initialize();

      expect(mockSQLiteService.initialize).toHaveBeenCalled();
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining('CREATE TABLE IF NOT EXISTS vault_change_log'),
      );
      expect(mockDb.exec).toHaveBeenCalledWith(
        expect.stringContaining(
          'CREATE TABLE IF NOT EXISTS vault_sync_conflicts',
        ),
      );
    });

    it('should only initialize once', async () => {
      await repository.initialize();
      await repository.initialize();
      await repository.initialize();

      expect(mockSQLiteService.initialize).toHaveBeenCalledTimes(1);
      expect(mockDb.exec).toHaveBeenCalledTimes(1);
    });
  });

  describe('recordChange', () => {
    beforeEach(() => {
      mockRecordStatements(null);
    });

    it('should record a local change with version 1 for first entry', async () => {
      const result = await repository.recordChange(
        'create',
        'unit',
        'unit-123',
        'hash123',
        '{"name":"Atlas"}',
      );

      expect(result.id).toBe(`change-${mockUUID}`);
      expect(result.changeType).toBe('create');
      expect(result.contentType).toBe('unit');
      expect(result.itemId).toBe('unit-123');
      expect(result.version).toBe(1);
      expect(result.contentHash).toBe('hash123');
      expect(result.data).toBe('{"name":"Atlas"}');
      expect(result.synced).toBe(false);
      expect(result.sourceId).toBeNull();
    });

    it('should increment version number for subsequent entries', async () => {
      mockRecordStatements(5);

      const result = await repository.recordChange(
        'update',
        'unit',
        'unit-123',
        'hash456',
        '{"name":"Updated"}',
      );

      expect(result.version).toBe(6);
    });

    it('should mark remote changes as synced', async () => {
      const result = await repository.recordChange(
        'create',
        'unit',
        'unit-123',
        'hash123',
        '{"name":"Atlas"}',
        'PEER-1234',
      );

      expect(result.synced).toBe(true);
      expect(result.sourceId).toBe('PEER-1234');
    });

    it('should handle null contentHash for delete operations', async () => {
      const result = await repository.recordChange(
        'delete',
        'unit',
        'unit-123',
        null,
        null,
      );

      expect(result.changeType).toBe('delete');
      expect(result.contentHash).toBeNull();
      expect(result.data).toBeNull();
    });

    it('should record changes for all content types', async () => {
      const contentTypes: Array<ShareableContentType | 'folder'> = [
        'unit',
        'pilot',
        'force',
        'encounter',
        'folder',
      ];

      for (const contentType of contentTypes) {
        const result = await repository.recordChange(
          'create',
          contentType,
          `${contentType}-123`,
          'hash',
          '{}',
        );
        expect(result.contentType).toBe(contentType);
      }
    });

    it('should record all change types', async () => {
      const changeTypes: ChangeType[] = ['create', 'update', 'delete', 'move'];

      for (const changeType of changeTypes) {
        const result = await repository.recordChange(
          changeType,
          'unit',
          'unit-123',
          changeType === 'delete' ? null : 'hash',
          changeType === 'delete' ? null : '{}',
        );
        expect(result.changeType).toBe(changeType);
      }
    });

    it('should set timestamp to current ISO date', async () => {
      const beforeRecord = new Date().toISOString();

      const result = await repository.recordChange(
        'create',
        'unit',
        'unit-123',
        'hash',
        '{}',
      );

      const afterRecord = new Date().toISOString();
      expect(result.timestamp >= beforeRecord).toBe(true);
      expect(result.timestamp <= afterRecord).toBe(true);
    });
  });

  describe('getUnsynced', () => {
    it('should return all unsynced changes', async () => {
      const unsyncedEntries = [
        createMockStoredEntry({ id: 'c1', version: 1, synced: 0 }),
        createMockStoredEntry({ id: 'c2', version: 2, synced: 0 }),
      ];
      mockStatement.all.mockReturnValue(unsyncedEntries);

      const result = await repository.getUnsynced();

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'SELECT * FROM vault_change_log WHERE synced = 0 ORDER BY version ASC',
      );
      expect(result).toHaveLength(2);
      expect(result.every((e) => !e.synced)).toBe(true);
    });

    it('should return empty array when no unsynced changes', async () => {
      mockStatement.all.mockReturnValue([]);

      const result = await repository.getUnsynced();

      expect(result).toEqual([]);
    });
  });

  describe('getChangesSince', () => {
    it('should return changes after specified version', async () => {
      const changes = [
        createMockStoredEntry({ id: 'c6', version: 6 }),
        createMockStoredEntry({ id: 'c7', version: 7 }),
      ];
      mockStatement.all.mockReturnValue(changes);

      const result = await repository.getChangesSince(5);

      expect(mockDb.prepare).toHaveBeenCalledWith(
        'SELECT * FROM vault_change_log WHERE version > ? ORDER BY version ASC LIMIT ?',
      );
      expect(mockStatement.all).toHaveBeenCalledWith(5, 100);
      expect(result).toHaveLength(2);
    });

    it('should respect custom limit', async () => {
      mockStatement.all.mockReturnValue([]);

      await repository.getChangesSince(5, 50);

      expect(mockStatement.all).toHaveBeenCalledWith(5, 50);
    });

    it('should return empty array when no changes after version', async () => {
      mockStatement.all.mockReturnValue([]);

      const result = await repository.getChangesSince(999);

      expect(result).toEqual([]);
    });
  });
});
