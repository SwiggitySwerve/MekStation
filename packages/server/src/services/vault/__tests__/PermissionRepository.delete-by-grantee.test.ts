/**
 * Permission Repository Tests
 *
 * Tests for the vault permission persistence layer using SQLite.
 */

import {
  PermissionRepository,
  resetPermissionRepository,
} from '@/services/vault/PermissionRepository';

import {
  grant,
  mockDatabase,
  mockSQLiteService,
} from './permissionSqliteDouble';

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

  describe('deleteByGrantee', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should delete all permissions for a grantee', async () => {
      await repository.create(grant({ scopeId: 'unit-1' }));
      await repository.create(grant({ scopeId: 'unit-2', level: 'write' }));
      await repository.create(
        grant({ granteeId: 'OTHER-USER', scopeId: 'unit-1' }),
      );

      const count = await repository.deleteByGrantee('ABCD-EFGH-JKLM-NPQR');

      expect(count).toBe(2);

      const remaining = await repository.getAll();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].granteeId).toBe('OTHER-USER');
    });

    it('should return 0 for unknown grantee', async () => {
      const count = await repository.deleteByGrantee('unknown');

      expect(count).toBe(0);
    });
  });

  describe('deleteByItem', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should delete all permissions for an item', async () => {
      await repository.create(grant({ granteeId: 'user-1' }));
      await repository.create(grant({ granteeId: 'user-2', level: 'write' }));
      await repository.create(
        grant({ granteeId: 'user-1', scopeId: 'unit-456' }),
      );

      const count = await repository.deleteByItem('item', 'unit-123');

      expect(count).toBe(2);

      const remaining = await repository.getAll();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].scopeId).toBe('unit-456');
    });

    it('should return 0 for unknown item', async () => {
      const count = await repository.deleteByItem('item', 'unknown');

      expect(count).toBe(0);
    });
  });
});
