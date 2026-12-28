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

  describe('rowToGrant conversion', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should correctly convert database row to IPermissionGrant', async () => {
      const created = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
        granteeName: 'Test User',
      });

      const found = await repository.getById(created.id);

      expect(found).not.toBeNull();
      expect(found!.id).toEqual(expect.any(String));
      expect(found!.granteeId).toBe('ABCD-EFGH-JKLM-NPQR');
      expect(found!.scopeType).toBe('item');
      expect(found!.scopeId).toBe('unit-123');
      expect(found!.scopeCategory).toBeNull();
      expect(found!.level).toBe('read');
      expect(found!.expiresAt).toBeNull();
      expect(found!.createdAt).toEqual(expect.any(String));
      expect(found!.granteeName).toBe('Test User');
    });

    it('should handle null granteeName correctly', async () => {
      const created = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
        // No granteeName
      });

      const found = await repository.getById(created.id);

      expect(found?.granteeName).toBeUndefined();
    });
  });
});
