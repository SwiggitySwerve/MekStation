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
  mockRecordChange,
  mockGetChangesSince,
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

  describe('recordFolderChange', () => {
    it('should record folder create change', async () => {
      const mockEntry = createMockChangeLogEntry({
        changeType: 'create',
        contentType: 'folder',
        itemId: 'folder-123',
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      const result = await syncEngine.recordFolderChange(
        'create',
        'folder-123',
      );

      expect(mockRecordChange).toHaveBeenCalledWith(
        'create',
        'folder',
        'folder-123',
        null,
        null,
      );
      expect(result.contentType).toBe('folder');
    });

    it('should record folder update change with data', async () => {
      const folderData = '{"name":"Updated Folder"}';
      const mockEntry = createMockChangeLogEntry({
        changeType: 'update',
        contentType: 'folder',
        data: folderData,
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      const result = await syncEngine.recordFolderChange(
        'update',
        'folder-123',
        folderData,
      );

      expect(mockRecordChange).toHaveBeenCalledWith(
        'update',
        'folder',
        'folder-123',
        null,
        folderData,
      );
      expect(result.data).toBe(folderData);
    });
  });

  // ===========================================================================
  // recordFolderItemAdded
  // ===========================================================================

  describe('recordFolderItemAdded', () => {
    it('should record item addition to folder', async () => {
      const mockEntry = createMockChangeLogEntry({
        contentType: 'folder',
        changeType: 'update',
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      const result = await syncEngine.recordFolderItemAdded(
        'folder-123',
        'unit-456',
        'unit',
      );

      expect(mockRecordChange).toHaveBeenCalledWith(
        'update',
        'folder',
        'folder-123',
        null,
        JSON.stringify({
          action: 'item_added',
          folderId: 'folder-123',
          itemId: 'unit-456',
          itemType: 'unit',
        }),
      );
      expect(result.changeType).toBe('update');
    });
  });

  // ===========================================================================
  // recordFolderItemRemoved
  // ===========================================================================

  describe('recordFolderItemRemoved', () => {
    it('should record item removal from folder', async () => {
      const mockEntry = createMockChangeLogEntry({
        contentType: 'folder',
        changeType: 'update',
      });
      mockRecordChange.mockResolvedValue(mockEntry);

      const result = await syncEngine.recordFolderItemRemoved(
        'folder-123',
        'pilot-789',
        'pilot',
      );

      expect(mockRecordChange).toHaveBeenCalledWith(
        'update',
        'folder',
        'folder-123',
        null,
        JSON.stringify({
          action: 'item_removed',
          folderId: 'folder-123',
          itemId: 'pilot-789',
          itemType: 'pilot',
        }),
      );
      expect(result.changeType).toBe('update');
    });
  });

  // ===========================================================================
  // getChangesForFolder
  // ===========================================================================

  describe('getChangesForFolder', () => {
    it('should filter out unrelated changes', async () => {
      const relatedChange = createMockChangeLogEntry({
        contentType: 'folder',
        itemId: 'folder-123',
      });
      const unrelatedChange = createMockChangeLogEntry({
        contentType: 'unit',
        itemId: 'unit-789',
        data: JSON.stringify({ folderId: 'other-folder' }),
      });
      mockGetChangesSince.mockResolvedValue([relatedChange, unrelatedChange]);

      const result = await syncEngine.getChangesForFolder('folder-123');

      expect(result).toHaveLength(1);
      expect(result[0].itemId).toBe('folder-123');
    });

    it('should respect fromVersion parameter', async () => {
      mockGetChangesSince.mockResolvedValue([]);

      await syncEngine.getChangesForFolder('folder-123', 10);

      expect(mockGetChangesSince).toHaveBeenCalledWith(10, expect.any(Number));
    });

    it('should respect limit parameter', async () => {
      mockGetChangesSince.mockResolvedValue([]);

      await syncEngine.getChangesForFolder('folder-123', 0, 50);

      // Internally multiplies limit by 10 to ensure enough changes are fetched
      expect(mockGetChangesSince).toHaveBeenCalledWith(0, 500);
    });

    it('should handle invalid JSON in change data', async () => {
      const invalidChange = createMockChangeLogEntry({
        contentType: 'unit',
        itemId: 'unit-456',
        data: 'not-json',
      });
      mockGetChangesSince.mockResolvedValue([invalidChange]);

      const result = await syncEngine.getChangesForFolder('folder-123');

      expect(result).toHaveLength(0);
    });
  });
});
