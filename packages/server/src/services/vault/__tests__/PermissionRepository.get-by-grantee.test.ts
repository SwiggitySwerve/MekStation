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

  describe('getByGrantee', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should return all permissions for a grantee', async () => {
      await repository.create(grant({ scopeId: 'unit-1' }));
      await repository.create(grant({ scopeId: 'unit-2', level: 'write' }));
      await repository.create(
        grant({ granteeId: 'OTHER-USER-CODE', scopeId: 'unit-1' }),
      );

      const grants = await repository.getByGrantee('ABCD-EFGH-JKLM-NPQR');

      expect(grants).toHaveLength(2);
      expect(grants.every((g) => g.granteeId === 'ABCD-EFGH-JKLM-NPQR')).toBe(
        true,
      );
    });

    it('should return empty array for unknown grantee', async () => {
      const grants = await repository.getByGrantee('unknown-grantee');

      expect(grants).toHaveLength(0);
    });
  });

  describe('getByItem', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should return all permissions for an item', async () => {
      await repository.create(grant({ granteeId: 'user-1' }));
      await repository.create(grant({ granteeId: 'user-2', level: 'write' }));
      await repository.create(
        grant({ granteeId: 'user-1', scopeId: 'unit-456' }),
      );

      const grants = await repository.getByItem('item', 'unit-123');

      expect(grants).toHaveLength(2);
      expect(grants.every((g) => g.scopeId === 'unit-123')).toBe(true);
    });

    it('should return empty array for unknown item', async () => {
      const grants = await repository.getByItem('item', 'unknown-item');

      expect(grants).toHaveLength(0);
    });
  });
});
