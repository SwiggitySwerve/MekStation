/**
 * @jest-environment node
 */

import Database from 'better-sqlite3';

import { PermissionRepository } from '@/services/vault/PermissionRepository';
import { PermissionService } from '@/services/vault/PermissionService';

let database: Database.Database;

jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => ({
    initialize: jest.fn(),
    getDatabase: () => database,
  }),
}));

describe('PermissionService', () => {
  let service: PermissionService;

  beforeEach(() => {
    database = new Database(':memory:');
    service = new PermissionService(new PermissionRepository());
  });

  afterEach(() => database.close());

  describe('revokeAllForGrantee', () => {
    it('should revoke all permissions for a grantee', async () => {
      await service.grant({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-1',
        level: 'read',
      });
      await service.grant({
        granteeId: 'ABCD-EFGH-JKLM-NPQR',
        scopeType: 'item',
        scopeId: 'unit-2',
        level: 'write',
      });
      await service.grant({
        granteeId: 'OTHER-USER-CODE',
        scopeType: 'item',
        scopeId: 'unit-1',
        level: 'read',
      });

      const count = await service.revokeAllForGrantee('ABCD-EFGH-JKLM-NPQR');

      expect(count).toBe(2);

      const remaining = await service.getAllGrants();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].granteeId).toBe('OTHER-USER-CODE');
    });
  });

  describe('revokeAllForItem', () => {
    it('should revoke all permissions for an item', async () => {
      await service.grant({
        granteeId: 'user-1',
        scopeType: 'item',
        scopeId: 'unit-123',
        level: 'read',
      });
      await service.grant({
        granteeId: 'user-2',
        scopeType: 'item',
        scopeId: 'unit-123',
        level: 'write',
      });
      await service.grant({
        granteeId: 'user-1',
        scopeType: 'item',
        scopeId: 'unit-456',
        level: 'read',
      });

      const count = await service.revokeAllForItem('item', 'unit-123');

      expect(count).toBe(2);

      const remaining = await service.getAllGrants();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].scopeId).toBe('unit-456');
    });
  });
});
