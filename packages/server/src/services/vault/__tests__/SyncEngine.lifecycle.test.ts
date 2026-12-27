/**
 * Sync Engine Tests
 *
 * Comprehensive tests for the SyncEngine class covering
 * change tracking, reconciliation, conflict detection/resolution,
 * sync state management, and folder-level sync operations.
 */

import { SyncEngine, getSyncEngine, resetSyncEngine } from '../SyncEngine';
import {
  createMockChangeLogEntry,
  freshSyncEngine,
  mockChangeLogRepository,
  mockNoLocalChange,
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

  describe('getSyncEngine', () => {
    beforeEach(() => {
      resetSyncEngine();
    });

    it('should return singleton instance', () => {
      const instance1 = getSyncEngine();
      const instance2 = getSyncEngine();

      expect(instance1).toBe(instance2);
    });
  });

  describe('resetSyncEngine', () => {
    it('should clear the singleton instance', () => {
      const instance1 = getSyncEngine();
      resetSyncEngine();
      const instance2 = getSyncEngine();

      expect(instance1).not.toBe(instance2);
    });
  });

  // ===========================================================================
  // Edge Cases and Error Handling
  // ===========================================================================

  describe('Edge Cases', () => {
    it('should handle applying changes with max version calculation', async () => {
      const changes = [
        createMockChangeLogEntry({ version: 3 }),
        createMockChangeLogEntry({ version: 7 }),
        createMockChangeLogEntry({ version: 5 }),
      ];
      mockNoLocalChange();

      await syncEngine.applyRemoteChanges('PEER-123', changes);

      const state = syncEngine.getSyncState('PEER-123');
      expect(state?.lastVersion).toBe(7);
    });

    it('should handle sync state updates preserving max version', async () => {
      mockNoLocalChange();

      // First apply with version 10
      await syncEngine.applyRemoteChanges('PEER-123', [
        createMockChangeLogEntry({ version: 10 }),
      ]);

      // Then apply with version 5 (should not decrease)
      await syncEngine.applyRemoteChanges('PEER-123', [
        createMockChangeLogEntry({ version: 5 }),
      ]);

      const state = syncEngine.getSyncState('PEER-123');
      expect(state?.lastVersion).toBe(10);
    });

    it('should handle concurrent operations on different peers', async () => {
      mockNoLocalChange();

      const [result1, result2] = await Promise.all([
        syncEngine.applyRemoteChanges('PEER-1', [
          createMockChangeLogEntry({ version: 1 }),
        ]),
        syncEngine.applyRemoteChanges('PEER-2', [
          createMockChangeLogEntry({ version: 2 }),
        ]),
      ]);

      expect(result1.applied).toHaveLength(1);
      expect(result2.applied).toHaveLength(1);

      expect(syncEngine.getSyncState('PEER-1')?.lastVersion).toBe(1);
      expect(syncEngine.getSyncState('PEER-2')?.lastVersion).toBe(2);
    });
  });
});
