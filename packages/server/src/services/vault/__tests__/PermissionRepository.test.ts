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

  // ===========================================================================
  // Initialization
  // ===========================================================================

  describe('initialize', () => {
    it('should initialize the repository and create table', async () => {
      repository = new PermissionRepository();
      await repository.initialize();

      expect(mockSQLiteService.initialize).toHaveBeenCalled();
      expect(mockDatabase.exec).toHaveBeenCalled();
    });

    it('should only initialize once', async () => {
      repository = new PermissionRepository();
      await repository.initialize();
      await repository.initialize();

      // exec should only be called once
      expect(mockDatabase.exec).toHaveBeenCalledTimes(1);
    });
  });

  describe('create', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should create an item permission', async () => {
      const grant = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
        granteeName: 'Test User',
      });

      expect(grant.id).toBe('perm-test-uuid-1');
      expect(grant.granteeId).toBe('ABCD-EFGH-JKLM-NPQR');
      expect(grant.scopeType).toBe('item');
      expect(grant.scopeId).toBe('unit-123');
      expect(grant.level).toBe('read');
      expect(grant.granteeName).toBe('Test User');
      expect(grant.createdAt).toBeDefined();
    });

    it('should create a category permission', async () => {
      const grant = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'category',
        scopeId: null,
        scopeCategory: 'units',
        level: 'write',
        expiresAt: null,
      });

      expect(grant.scopeType).toBe('category');
      expect(grant.scopeCategory).toBe('units');
      expect(grant.level).toBe('write');
    });

    it('should create a vault-wide permission', async () => {
      const grant = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'all',
        scopeId: null,
        scopeCategory: null,
        level: 'admin',
        expiresAt: null,
      });

      expect(grant.scopeType).toBe('all');
      expect(grant.level).toBe('admin');
    });

    it('should create a permission with expiry', async () => {
      const expiresAt = new Date(Date.now() + 86400000).toISOString();
      const grant = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt,
      });

      expect(grant.expiresAt).toBe(expiresAt);
    });

    it('should create a public permission', async () => {
      const grant = await repository.create({
        granteeId: 'public',
        scopeType: 'item',
        scopeId: 'unit-public',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
      });

      expect(grant.granteeId).toBe('public');
    });
  });

  describe('getById', () => {
    beforeEach(() => {
      repository = new PermissionRepository();
    });

    it('should return permission by ID', async () => {
      const created = await repository.create({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-123',
        scopeCategory: null,
        level: 'read',
        expiresAt: null,
      });

      const found = await repository.getById(created.id);

      expect(found).not.toBeNull();
      expect(found?.id).toBe(created.id);
      expect(found?.granteeId).toBe('ABCD-EFGH-JKLM-NPQR');
    });

    it('should return null for non-existent ID', async () => {
      const found = await repository.getById('non-existent-id');

      expect(found).toBeNull();
    });
  });
});
