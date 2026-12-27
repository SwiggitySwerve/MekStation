/**
 * Change Log Repository Tests
 *
 * Comprehensive tests for the ChangeLogRepository class covering
 * all CRUD operations, conflict management, and query methods.
 */

import type { IStoredChangeLogEntry } from '@/types/vault';

import { ChangeLogRepository } from '../ChangeLogRepository';
import {
  freshRepository,
  mockRecordStatements,
  mockSQLiteService,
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

  describe('rowToEntry conversion', () => {
    it('should correctly map all stored fields', async () => {
      const storedEntry: IStoredChangeLogEntry = {
        id: 'change-full',
        change_type: 'update',
        content_type: 'pilot',
        item_id: 'pilot-kerensky',
        timestamp: '2024-06-15T12:00:00.000Z',
        version: 42,
        content_hash: 'fullhash123',
        data: '{"name":"Kerensky","skill":2}',
        synced: 1,
        source_id: 'PEER-REMOTE',
      };
      mockStatement.all.mockReturnValue([storedEntry]);

      const result = await repository.getUnsynced();

      expect(result[0]).toEqual({
        id: 'change-full',
        changeType: 'update',
        contentType: 'pilot',
        itemId: 'pilot-kerensky',
        timestamp: '2024-06-15T12:00:00.000Z',
        version: 42,
        contentHash: 'fullhash123',
        data: '{"name":"Kerensky","skill":2}',
        synced: true,
        sourceId: 'PEER-REMOTE',
      });
    });

    it('should handle null values correctly', async () => {
      const storedEntry: IStoredChangeLogEntry = {
        id: 'change-null',
        change_type: 'delete',
        content_type: 'unit',
        item_id: 'unit-deleted',
        timestamp: '2024-01-01T00:00:00.000Z',
        version: 1,
        content_hash: null,
        data: null,
        synced: 0,
        source_id: null,
      };
      mockStatement.all.mockReturnValue([storedEntry]);

      const result = await repository.getUnsynced();

      expect(result[0].contentHash).toBeNull();
      expect(result[0].data).toBeNull();
      expect(result[0].synced).toBe(false);
      expect(result[0].sourceId).toBeNull();
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty data string', async () => {
      mockRecordStatements(0);

      const result = await repository.recordChange(
        'create',
        'unit',
        'unit-123',
        'hash',
        '',
      );

      expect(result.data).toBe('');
    });

    it('should handle very large version numbers', async () => {
      mockRecordStatements(999999);

      const result = await repository.recordChange(
        'update',
        'unit',
        'unit-123',
        'hash',
        '{}',
      );

      expect(result.version).toBe(1000000);
    });
  });
});
