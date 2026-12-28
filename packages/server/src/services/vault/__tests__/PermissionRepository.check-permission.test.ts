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

  describe('checkPermission', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should find explicit item permission', async () => {
      await repository.create(grant());

      const level = await repository.checkPermission(
        'ABCD-EFGH-JKLM-NPQR',
        'item',
        'unit-123',
      );

      expect(level).toBe('read');
    });

    it('should find category permission', async () => {
      await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'category',
        scopeId: null,
        scopeCategory: 'units',
        level: 'write',
        expiresAt: null,
      });

      const level = await repository.checkPermission(
        'ABCD-EFGH-JKLM-NPQR',
        'item',
        'unit-123',
        'units',
      );

      expect(level).toBe('write');
    });

    it('should find vault-wide permission', async () => {
      await repository.create(
        grant({ scopeType: 'all', scopeId: null, level: 'admin' }),
      );

      const level = await repository.checkPermission(
        'ABCD-EFGH-JKLM-NPQR',
        'item',
        'unit-123',
      );

      expect(level).toBe('admin');
    });

    it('should find public permission for non-public grantee', async () => {
      await repository.create(
        grant({ granteeId: 'public', scopeId: 'unit-public' }),
      );

      const level = await repository.checkPermission(
        'SOME-OTHER-USER',
        'item',
        'unit-public',
      );

      expect(level).toBe('read');
    });

    it('should return null when no permission exists', async () => {
      const level = await repository.checkPermission(
        'ABCD-EFGH-JKLM-NPQR',
        'item',
        'unit-123',
      );

      expect(level).toBeNull();
    });

    it('should not find expired permissions', async () => {
      const expiredAt = new Date(Date.now() - 1000).toISOString();
      await repository.create(grant({ expiresAt: expiredAt }));

      const level = await repository.checkPermission(
        'ABCD-EFGH-JKLM-NPQR',
        'item',
        'unit-123',
      );

      expect(level).toBeNull();
    });

    it('should find non-expired permissions', async () => {
      const futureAt = new Date(Date.now() + 86400000).toISOString();
      await repository.create(grant({ expiresAt: futureAt }));

      const level = await repository.checkPermission(
        'ABCD-EFGH-JKLM-NPQR',
        'item',
        'unit-123',
      );

      expect(level).toBe('read');
    });
  });
});
