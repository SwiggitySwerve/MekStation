/**
 * Sync Engine Tests
 *
 * Comprehensive tests for the SyncEngine class covering
 * change tracking, reconciliation, conflict detection/resolution,
 * sync state management, and folder-level sync operations.
 */

import { SyncEngine, type ContentHashFn } from '../SyncEngine';
import {
  createMockChangeLogEntry,
  freshSyncEngine,
  mockChangeLogRepository,
  mockRecordChange,
} from './syncEngine.test-helpers';

jest.mock('../ChangeLogRepository', () => ({
  ChangeLogRepository: jest
    .fn()
    .mockImplementation(() => mockChangeLogRepository),
  getChangeLogRepository: jest.fn(() => mockChangeLogRepository),
}));

describe('SyncEngine', () => {
  let syncEngine: SyncEngine;

  beforeEach(() => {
    syncEngine = freshSyncEngine();
  });

  // ===========================================================================
  // Constructor
  // ===========================================================================

  describe('constructor', () => {
    it('should initialize with empty sync states', () => {
      const engine = new SyncEngine(mockChangeLogRepository as never);
      expect(engine.getAllSyncStates()).toEqual([]);
    });
  });

  // ===========================================================================
  // setContentHashFn
  // ===========================================================================

  describe('setContentHashFn', () => {
    it('should allow changing the hash function', async () => {
      const hashFn1: ContentHashFn = jest.fn().mockResolvedValue('hash1');
      const hashFn2: ContentHashFn = jest.fn().mockResolvedValue('hash2');

      syncEngine.setContentHashFn(hashFn1);
      syncEngine.setContentHashFn(hashFn2);

      mockRecordChange.mockResolvedValue(createMockChangeLogEntry());
      await syncEngine.recordChange('create', 'unit', 'unit-123');

      expect(hashFn1).not.toHaveBeenCalled();
      expect(hashFn2).toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // recordChange
  // ===========================================================================

  describe('recordChange', () => {
    it('should record a change without hash function', async () => {
      const mockEntry = createMockChangeLogEntry({
        changeType: 'create',
        contentType: 'unit',
        itemId: 'unit-123',
        contentHash: null,
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      const result = await syncEngine.recordChange(
        'create',
        'unit',
        'unit-123',
      );

      expect(mockRecordChange).toHaveBeenCalledWith(
        'create',
        'unit',
        'unit-123',
        null,
        null,
      );
      expect(result).toEqual(mockEntry);
    });

    it('should record a change with hash function', async () => {
      const hashFn: ContentHashFn = jest
        .fn()
        .mockResolvedValue('computed-hash');
      syncEngine.setContentHashFn(hashFn);

      const mockEntry = createMockChangeLogEntry({
        contentHash: 'computed-hash',
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      await syncEngine.recordChange('create', 'unit', 'unit-123');

      expect(mockRecordChange).toHaveBeenCalledWith(
        'create',
        'unit',
        'unit-123',
        'computed-hash',
        null,
      );
      expect(hashFn).toHaveBeenCalledWith('unit-123', 'unit');
    });

    it('should record a change with data', async () => {
      const mockEntry = createMockChangeLogEntry({
        data: '{"name":"Test Unit"}',
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      const result = await syncEngine.recordChange(
        'create',
        'unit',
        'unit-123',
        '{"name":"Test Unit"}',
      );

      expect(mockRecordChange).toHaveBeenCalledWith(
        'create',
        'unit',
        'unit-123',
        null,
        '{"name":"Test Unit"}',
      );
      expect(result.data).toBe('{"name":"Test Unit"}');
    });

    it('should handle null hash from hash function', async () => {
      const hashFn: ContentHashFn = jest.fn().mockResolvedValue(null);
      syncEngine.setContentHashFn(hashFn);

      mockRecordChange.mockResolvedValue(
        createMockChangeLogEntry({ contentHash: null }),
      );

      await syncEngine.recordChange('delete', 'unit', 'unit-123');

      expect(mockRecordChange).toHaveBeenCalledWith(
        'delete',
        'unit',
        'unit-123',
        null,
        null,
      );
    });
  });
});
