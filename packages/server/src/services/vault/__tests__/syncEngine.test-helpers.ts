/**
 * Shared set-up of the SyncEngine suites that run on a mocked repository.
 * Each suite registers its own jest.mock of ChangeLogRepository, which hands
 * out `mockChangeLogRepository`.
 */

import type { IChangeLogEntry } from '@/types/vault';

import { SyncEngine, resetSyncEngine } from '../SyncEngine';

export const mockRecordChange = jest.fn();
export const mockGetChangesSince = jest.fn();
export const mockGetUnsynced = jest.fn();
export const mockGetCurrentVersion = jest.fn();
export const mockGetLatestForItem = jest.fn();
export const mockMarkSynced = jest.fn();
export const mockRecordConflict = jest.fn();
export const mockGetPendingConflicts = jest.fn();
export const mockResolveConflict = jest.fn();

export const mockChangeLogRepository = {
  recordChange: mockRecordChange,
  getChangesSince: mockGetChangesSince,
  getUnsynced: mockGetUnsynced,
  getCurrentVersion: mockGetCurrentVersion,
  getLatestForItem: mockGetLatestForItem,
  markSynced: mockMarkSynced,
  recordConflict: mockRecordConflict,
  getPendingConflicts: mockGetPendingConflicts,
  resolveConflict: mockResolveConflict,
};

export const createMockChangeLogEntry = (
  overrides: Partial<IChangeLogEntry> = {},
): IChangeLogEntry => ({
  id: `change-${Math.random().toString(36).slice(2, 11)}`,
  changeType: 'create',
  contentType: 'unit',
  itemId: 'unit-atlas-1',
  timestamp: '2024-01-15T10:00:00.000Z',
  version: 1,
  contentHash: 'hash123',
  data: '{"name":"Atlas AS7-D"}',
  synced: false,
  sourceId: null,
  ...overrides,
});

/** Clear the spies and the singleton, then build an engine on the mock. */
export function freshSyncEngine(): SyncEngine {
  jest.clearAllMocks();
  resetSyncEngine();
  return new SyncEngine(mockChangeLogRepository as never);
}

/** No local change for any item, so a remote change is applied and recorded. */
export function mockNoLocalChange(): void {
  mockGetLatestForItem.mockResolvedValue(null);
  mockRecordChange.mockResolvedValue(createMockChangeLogEntry());
}
