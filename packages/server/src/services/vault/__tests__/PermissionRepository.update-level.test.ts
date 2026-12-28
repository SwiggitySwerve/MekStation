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

  describe('updateLevel', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should update permission level', async () => {
      const created = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
      });

      const success = await repository.updateLevel(created.id, 'write');

      expect(success).toBe(true);

      const updated = await repository.getById(created.id);
      expect(updated?.level).toBe('write');
    });

    it('should return false for non-existent permission', async () => {
      const success = await repository.updateLevel('non-existent', 'write');

      expect(success).toBe(false);
    });
  });

  describe('delete', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should delete a permission', async () => {
      const created = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
      });

      const success = await repository.delete(created.id);

      expect(success).toBe(true);

      const found = await repository.getById(created.id);
      expect(found).toBeNull();
    });

    it('should return false for non-existent permission', async () => {
      const success = await repository.delete('non-existent');

      expect(success).toBe(false);
    });
  });
});
