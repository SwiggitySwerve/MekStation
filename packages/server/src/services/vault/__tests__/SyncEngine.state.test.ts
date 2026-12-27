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
  mockMarkSynced,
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

  describe('getSyncState', () => {
    it('should return sync state after it is created', async () => {
      mockNoLocalChange();

      await syncEngine.applyRemoteChanges('PEER-123', [
        createMockChangeLogEntry({ version: 5 }),
      ]);

      const state = syncEngine.getSyncState('PEER-123');

      expect(state).toBeDefined();
      expect(state?.peerId).toBe('PEER-123');
      expect(state?.lastVersion).toBe(5);
    });
  });

  // ===========================================================================
  // setSyncStatus
  // ===========================================================================

  describe('setSyncStatus', () => {
    it('should create new state if peer has no state', () => {
      syncEngine.setSyncStatus('NEW-PEER', 'idle');

      const state = syncEngine.getSyncState('NEW-PEER');
      expect(state).toBeDefined();
      expect(state?.peerId).toBe('NEW-PEER');
      expect(state?.lastVersion).toBe(0);
      expect(state?.lastSyncAt).toBeNull();
    });

    it('should preserve other state fields when updating status', async () => {
      mockNoLocalChange();

      await syncEngine.applyRemoteChanges('PEER-123', [
        createMockChangeLogEntry({ version: 15 }),
      ]);

      syncEngine.setSyncStatus('PEER-123', 'error');

      const state = syncEngine.getSyncState('PEER-123');
      expect(state?.lastVersion).toBe(15);
      expect(state?.status).toBe('error');
    });
  });

  // ===========================================================================
  // markSyncedToPeer
  // ===========================================================================

  describe('markSyncedToPeer', () => {
    it('should mark changes as synced', async () => {
      mockMarkSynced.mockResolvedValue(3);

      await syncEngine.markSyncedToPeer('PEER-123', ['c1', 'c2', 'c3']);

      expect(mockMarkSynced).toHaveBeenCalledWith(['c1', 'c2', 'c3']);
    });
  });

  // ===========================================================================
  // getAllSyncStates
  // ===========================================================================

  describe('getAllSyncStates', () => {
    it('should return all sync states', () => {
      syncEngine.setSyncStatus('PEER-1', 'idle');
      syncEngine.setSyncStatus('PEER-2', 'syncing');
      syncEngine.setSyncStatus('PEER-3', 'error');

      const states = syncEngine.getAllSyncStates();

      expect(states).toHaveLength(3);
      expect(states.map((s) => s.peerId).sort()).toEqual([
        'PEER-1',
        'PEER-2',
        'PEER-3',
      ]);
    });
  });

  // ===========================================================================
  // resetSyncState
  // ===========================================================================

  describe('resetSyncState', () => {
    it('should not affect other peers', () => {
      syncEngine.setSyncStatus('PEER-1', 'idle');
      syncEngine.setSyncStatus('PEER-2', 'syncing');

      syncEngine.resetSyncState('PEER-1');

      expect(syncEngine.getSyncState('PEER-1')).toBeUndefined();
      expect(syncEngine.getSyncState('PEER-2')).toBeDefined();
    });
  });
});
