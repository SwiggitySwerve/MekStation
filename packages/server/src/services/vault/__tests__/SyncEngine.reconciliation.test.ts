/**
 * Sync Engine Tests
 *
 * Comprehensive tests for the SyncEngine class covering
 * change tracking, reconciliation, conflict detection/resolution,
 * sync state management, and folder-level sync operations.
 */

import { SyncEngine } from '../SyncEngine';
import {
  createMockChangeLogEntry,
  freshSyncEngine,
  mockChangeLogRepository,
  mockNoLocalChange,
  mockRecordChange,
  mockGetLatestForItem,
  mockRecordConflict,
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

  describe('applyRemoteChanges', () => {
    it('should apply new changes when no local changes exist', async () => {
      const remoteChanges = [
        createMockChangeLogEntry({ version: 1, itemId: 'item-1' }),
        createMockChangeLogEntry({ version: 2, itemId: 'item-2' }),
      ];
      mockNoLocalChange();

      const result = await syncEngine.applyRemoteChanges(
        'PEER-123',
        remoteChanges,
      );

      expect(result.applied).toHaveLength(2);
      expect(result.conflicts).toHaveLength(0);
      expect(result.skipped).toHaveLength(0);
    });

    it('should skip remote changes when local is newer', async () => {
      const remoteChange = createMockChangeLogEntry({
        version: 1,
        contentHash: 'remote-hash',
      });
      const localChange = createMockChangeLogEntry({
        version: 5,
        contentHash: 'local-hash',
        synced: true,
      });

      mockGetLatestForItem.mockResolvedValue(localChange);

      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        remoteChange,
      ]);

      expect(result.skipped).toHaveLength(1);
      expect(result.applied).toHaveLength(0);
    });

    it('should apply remote changes when remote is newer', async () => {
      const remoteChange = createMockChangeLogEntry({
        version: 10,
        contentHash: 'remote-hash',
      });
      const localChange = createMockChangeLogEntry({
        version: 5,
        contentHash: 'local-hash',
        synced: true,
      });

      mockGetLatestForItem.mockResolvedValue(localChange);
      mockRecordChange.mockResolvedValue(createMockChangeLogEntry());

      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        remoteChange,
      ]);

      expect(result.applied).toHaveLength(1);
    });

    it('should not conflict when hashes match', async () => {
      const sameHash = 'same-content-hash';
      const remoteChange = createMockChangeLogEntry({
        version: 5,
        contentHash: sameHash,
      });
      const localChange = createMockChangeLogEntry({
        version: 3,
        contentHash: sameHash,
        synced: false,
      });

      mockGetLatestForItem.mockResolvedValue(localChange);
      mockRecordChange.mockResolvedValue(createMockChangeLogEntry());

      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        remoteChange,
      ]);

      expect(result.conflicts).toHaveLength(0);
      // Should apply since versions differ but content is same
      expect(result.applied).toHaveLength(1);
    });

    it('should update sync state after applying changes', async () => {
      const remoteChanges = [createMockChangeLogEntry({ version: 10 })];
      mockNoLocalChange();

      await syncEngine.applyRemoteChanges('PEER-123', remoteChanges);

      const state = syncEngine.getSyncState('PEER-123');
      expect(state?.lastVersion).toBe(10);
      expect(state?.lastSyncAt).toBeDefined();
    });

    it('should handle empty changes array', async () => {
      const result = await syncEngine.applyRemoteChanges('PEER-123', []);

      expect(result.applied).toHaveLength(0);
      expect(result.conflicts).toHaveLength(0);
      expect(result.skipped).toHaveLength(0);
    });

    it('should handle multiple changes for same item', async () => {
      const itemId = 'unit-123';
      const remoteChanges = [
        createMockChangeLogEntry({ version: 1, itemId }),
        createMockChangeLogEntry({ version: 2, itemId }),
        createMockChangeLogEntry({ version: 3, itemId }),
      ];

      mockNoLocalChange();

      const result = await syncEngine.applyRemoteChanges(
        'PEER-123',
        remoteChanges,
      );

      expect(result.applied).toHaveLength(3);
    });
  });

  // ===========================================================================
  // Conflict Detection (isConflict via applyRemoteChanges)
  // ===========================================================================

  describe('conflict detection via applyRemoteChanges', () => {
    it('should not conflict when versions are equal', async () => {
      const remoteChange = createMockChangeLogEntry({
        version: 5,
        contentHash: 'remote-hash',
      });
      const localChange = createMockChangeLogEntry({
        version: 5, // Same version
        contentHash: 'local-hash',
        synced: false,
      });

      mockGetLatestForItem.mockResolvedValue(localChange);

      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        remoteChange,
      ]);

      expect(result.conflicts).toHaveLength(0);
    });

    it('should handle null hashes gracefully - no conflict when both null', async () => {
      const remoteChange = createMockChangeLogEntry({
        version: 5,
        contentHash: null,
      });
      const localChange = createMockChangeLogEntry({
        version: 3,
        contentHash: null,
        synced: false,
      });

      mockGetLatestForItem.mockResolvedValue(localChange);
      mockRecordChange.mockResolvedValue(createMockChangeLogEntry());

      // With null hashes (null !== null is false), no conflict - remote is newer so applied
      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        remoteChange,
      ]);

      expect(result.conflicts).toHaveLength(0);
      expect(result.applied).toHaveLength(1);
    });

    it('should conflict when one hash is null and other is not', async () => {
      const remoteChange = createMockChangeLogEntry({
        version: 5,
        contentHash: 'remote-hash',
      });
      const localChange = createMockChangeLogEntry({
        version: 3,
        contentHash: null,
        synced: false,
      });

      mockGetLatestForItem.mockResolvedValue(localChange);
      mockRecordConflict.mockResolvedValue('conflict-123');

      // Different hashes (null vs string), different versions, unsynced = conflict
      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        remoteChange,
      ]);

      expect(result.conflicts).toHaveLength(1);
    });

    it('should detect conflicts when both sides modified independently', async () => {
      mockGetLatestForItem.mockResolvedValue(
        createMockChangeLogEntry({
          version: 5,
          contentHash: 'local-hash',
          synced: false,
        }),
      );
      mockRecordConflict.mockResolvedValue('conflict-123');

      const result = await syncEngine.applyRemoteChanges('PEER-123', [
        createMockChangeLogEntry({ version: 6, contentHash: 'remote-hash' }),
      ]);

      expect(result.applied).toHaveLength(0);
      expect(result.conflicts).toHaveLength(1);
      expect(result.conflicts[0].id).toBe('conflict-123');
      expect(result.conflicts[0].localHash).toBe('local-hash');
      expect(result.conflicts[0].remoteHash).toBe('remote-hash');
    });
  });
});
