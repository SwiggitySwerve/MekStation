/**
 * Permission Repository Tests
 *
 * Tests for the vault permission persistence layer using SQLite.
 */

import {
  PermissionRepository,
  resetPermissionRepository,
} from '@/services/vault/PermissionRepository';

import { mockDatabase, mockSQLiteService } from './permissionSqliteDouble';

jest.mock('@/services/persistence', () => ({
  getSQLiteService: jest.fn(() => mockSQLiteService),
}));

// Mock crypto.randomUUID
let uuidCounter = 0;
const mockRandomUUID = jest.fn(() => `test-uuid-${++uuidCounter}`);
Object.defineProperty(global, 'crypto', {
  value: { randomUUID: mockRandomUUID },
});

// =============================================================================
// Tests
// =============================================================================

describe('PermissionRepository', () => {
  let repository: PermissionRepository;

  beforeEach(() => {
    // Reset state
    resetPermissionRepository();
    mockDatabase.tables.clear();
    mockDatabase.tables.set('vault_permissions', new Map());
    uuidCounter = 0;
    jest.clearAllMocks();
  });

  describe('getAll', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should return all permissions', async () => {
      await repository.create({
        granteeId: 'user-1',
        scopeType: 'item',
        scopeId: 'unit-1',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
      });
      await repository.create({
        granteeId: 'user-2',
        scopeType: 'category',
        scopeId: null,
        scopeCategory: 'units',
        level: 'write',
        expiresAt: null,
      });
      await repository.create({
        granteeId: 'user-3',
        scopeType: 'all',
        scopeId: null,
        scopeCategory: null,
        level: 'admin',
        expiresAt: null,
      });

      const grants = await repository.getAll();

      expect(grants).toHaveLength(3);
    });

    it('should return empty array when no permissions exist', async () => {
      const grants = await repository.getAll();

      expect(grants).toHaveLength(0);
    });
  });
});
