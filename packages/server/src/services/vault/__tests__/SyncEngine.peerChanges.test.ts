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
  mockGetChangesSince,
  mockGetUnsynced,
  mockGetCurrentVersion,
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

  describe('getChangesForPeer', () => {
    it('should get changes for a peer with no sync state', async () => {
      const changes = [
        createMockChangeLogEntry({ version: 1 }),
        createMockChangeLogEntry({ version: 2 }),
      ];
      mockGetChangesSince.mockResolvedValue(changes);

      const result = await syncEngine.getChangesForPeer('PEER-123');

      expect(mockGetChangesSince).toHaveBeenCalledWith(0, 100);
      expect(result).toEqual(changes);
    });

    it('should get changes since last sync version', async () => {
      // Set up sync state
      syncEngine.setSyncStatus('PEER-123', 'idle');
      await syncEngine.applyRemoteChanges('PEER-123', [
        createMockChangeLogEntry({ version: 5 }),
      ]);

      mockGetChangesSince.mockResolvedValue([]);

      await syncEngine.getChangesForPeer('PEER-123');

      expect(mockGetChangesSince).toHaveBeenCalledWith(5, 100);
    });

    it('should respect custom limit', async () => {
      mockGetChangesSince.mockResolvedValue([]);

      await syncEngine.getChangesForPeer('PEER-123', 50);

      expect(mockGetChangesSince).toHaveBeenCalledWith(0, 50);
    });
  });

  // ===========================================================================
  // getUnsyncedChanges
  // ===========================================================================

  describe('getUnsyncedChanges', () => {
    it('should return all unsynced changes', async () => {
      const unsyncedChanges = [
        createMockChangeLogEntry({ synced: false }),
        createMockChangeLogEntry({ synced: false }),
      ];
      mockGetUnsynced.mockResolvedValue(unsyncedChanges);

      const result = await syncEngine.getUnsyncedChanges();

      expect(mockGetUnsynced).toHaveBeenCalled();
      expect(result).toEqual(unsyncedChanges);
    });
  });

  // ===========================================================================
  // getCurrentVersion
  // ===========================================================================

  describe('getCurrentVersion', () => {
    it('should return current version from change log', async () => {
      mockGetCurrentVersion.mockResolvedValue(42);

      const result = await syncEngine.getCurrentVersion();

      expect(mockGetCurrentVersion).toHaveBeenCalled();
      expect(result).toBe(42);
    });
  });
});
