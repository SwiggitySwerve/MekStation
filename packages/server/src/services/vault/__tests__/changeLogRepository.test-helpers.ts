/**
 * Shared set-up of the ChangeLogRepository suites. Each suite registers its own
 * jest.mock of the persistence module, which hands out `mockSQLiteService`.
 */

import type { IStoredChangeLogEntry } from '@/types/vault';

import {
  ChangeLogRepository,
  resetChangeLogRepository,
} from '../ChangeLogRepository';

export interface MockStatement {
  run: jest.Mock;
  get: jest.Mock;
  all: jest.Mock;
}

export const createMockStatement = (
  returnValue?: unknown,
  changes = 0,
): MockStatement => ({
  run: jest.fn().mockReturnValue({ changes }),
  get: jest.fn().mockReturnValue(returnValue),
  all: jest.fn().mockReturnValue(returnValue ?? []),
});

export const mockDb = {
  exec: jest.fn(),
  prepare: jest.fn(),
};

export const mockSQLiteService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  getDatabase: jest.fn().mockReturnValue(mockDb),
};

// Mock crypto.randomUUID
export const mockUUID = 'test-uuid-1234';
Object.defineProperty(globalThis, 'crypto', {
  value: {
    randomUUID: jest.fn().mockReturnValue(mockUUID),
  },
});

export const createMockStoredEntry = (
  overrides: Partial<IStoredChangeLogEntry> = {},
): IStoredChangeLogEntry => ({
  id: 'change-test-123',
  change_type: 'create',
  content_type: 'unit',
  item_id: 'unit-atlas-1',
  timestamp: '2024-01-01T00:00:00.000Z',
  version: 1,
  content_hash: 'hash123',
  data: '{"name":"Atlas"}',
  synced: 0,
  source_id: null,
  ...overrides,
});

/** Clear the spies and build a repository with one blank prepared statement. */
export function freshRepository(): {
  repository: ChangeLogRepository;
  mockStatement: MockStatement;
} {
  jest.clearAllMocks();
  resetChangeLogRepository();
  const repository = new ChangeLogRepository();

  const mockStatement = createMockStatement();
  mockDb.prepare.mockReturnValue(mockStatement);
  return { repository, mockStatement };
}

/** Answer the two statements of recordChange, with `max` as the last version. */
export function mockRecordStatements(max: number | null): void {
  const maxVersionStmt = createMockStatement({ max });
  const insertStmt = createMockStatement(undefined, 1);

  mockDb.prepare.mockImplementation((sql: string) => {
    if (sql.includes('MAX(version)')) {
      return maxVersionStmt;
    }
    if (sql.includes('INSERT INTO')) {
      return insertStmt;
    }
    return createMockStatement();
  });
}
