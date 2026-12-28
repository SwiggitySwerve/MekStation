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
  mockResolveConflict,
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

  describe('setContentApplyFn', () => {
    it('invokes the apply callback for non-conflicting remote changes', async () => {
      mockNoLocalChange();
      const applyFn = jest.fn().mockResolvedValue(undefined);
      syncEngine.setContentApplyFn(applyFn);

      const remote = createMockChangeLogEntry({
        itemId: 'unit-atlas-1',
        data: '{"name":"Atlas AS7-D"}',
      });
      await syncEngine.applyRemoteChanges('peer-1', [remote]);

      expect(applyFn).toHaveBeenCalledWith(
        'unit-atlas-1',
        'unit',
        '{"name":"Atlas AS7-D"}',
      );
    });

    it('skips the apply callback when the remote change has no data', async () => {
      mockNoLocalChange();
      const applyFn = jest.fn();
      syncEngine.setContentApplyFn(applyFn);

      const remote = createMockChangeLogEntry({ data: null });
      await syncEngine.applyRemoteChanges('peer-1', [remote]);

      expect(applyFn).not.toHaveBeenCalled();
    });

    it('resolveFork marks resolved without forking when no data is supplied', async () => {
      mockResolveConflict.mockResolvedValue(true);
      const applyFn = jest.fn();
      syncEngine.setContentApplyFn(applyFn);

      const result = await syncEngine.resolveFork('conflict-1');

      expect(result).toBe(true);
      expect(applyFn).not.toHaveBeenCalled();
    });
  });
});
