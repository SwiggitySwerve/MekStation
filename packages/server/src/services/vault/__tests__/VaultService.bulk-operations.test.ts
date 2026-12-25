/**
 * Vault Service Tests
 *
 * Tests for vault folder management and sharing functionality.
 */

import { VaultService } from '@/services/vault/VaultService';

import {
  MockPermissionService,
  MockVaultFolderRepository,
  mockContacts,
} from './vaultService.test-helpers';

// =============================================================================
// Tests
// =============================================================================

describe('VaultService', () => {
  let service: VaultService;
  let mockFolderRepo: MockVaultFolderRepository;
  let mockPermissionService: MockPermissionService;

  beforeEach(() => {
    mockFolderRepo = new MockVaultFolderRepository();
    mockPermissionService = new MockPermissionService();
    service = new VaultService(
      mockFolderRepo as never,
      mockPermissionService as never,
    );
  });

  // ===========================================================================
  // Folder Management
  // ===========================================================================

  describe('Bulk Operations', () => {
    beforeEach(() => {
      mockContacts.clear();
      mockPermissionService.clear();
    });

    it('should share folder with multiple contacts', async () => {
      const folder = await service.createFolder('Shared');

      const result = await service.shareFolderWithContacts(folder.id, [
        { friendCode: 'PEER-1', level: 'read' },
        { friendCode: 'PEER-2', level: 'write' },
        { friendCode: 'PEER-3', level: 'admin' },
      ]);

      expect(result.success).toBe(3);
      expect(result.failed).toBe(0);
    });

    it('should share multiple items with contact', async () => {
      const result = await service.shareItemsWithContact(
        [
          { itemId: 'unit-1', itemType: 'unit' },
          { itemId: 'pilot-1', itemType: 'pilot' },
          { itemId: 'force-1', itemType: 'force' },
        ],
        'PEER-1234-ABCD',
        'read',
      );

      expect(result.success).toBe(3);
      expect(result.failed).toBe(0);
    });

    it('should share folder contents with contact', async () => {
      const folder = await service.createFolder('Units');
      await service.addItemToFolder(folder.id, 'unit-1', 'unit');
      await service.addItemToFolder(folder.id, 'unit-2', 'unit');

      const result = await service.shareFolderContentsWithContact(
        folder.id,
        'PEER-1234-ABCD',
        'read',
      );

      expect(result.folderShared).toBe(true);
      expect(result.itemsShared).toBe(2);
    });

    it('should revoke all permissions for contact', async () => {
      mockPermissionService.seedPermission({
        id: 'perm-1',
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'folder',
        scopeId: 'folder-1',
        level: 'read',
      });
      mockPermissionService.seedPermission({
        id: 'perm-2',
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'item',
        scopeId: 'unit:unit-1',
        level: 'write',
      });

      const revoked = await service.revokeAllForContact('PEER-1234-ABCD');

      expect(revoked).toBe(2);
    });

    it('should update permission level for all contact shares', async () => {
      mockPermissionService.seedPermission({
        id: 'perm-1',
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'folder',
        scopeId: 'folder-1',
        level: 'read',
      });
      mockPermissionService.seedPermission({
        id: 'perm-2',
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'item',
        scopeId: 'unit:unit-1',
        level: 'read',
      });

      const updated = await service.updateContactPermissionLevel(
        'PEER-1234-ABCD',
        'write',
      );

      expect(updated).toBe(2);
    });
  });

  describe('Delete Folder with Permissions', () => {
    beforeEach(() => {
      mockPermissionService.clear();
    });

    it('should revoke permissions when deleting folder', async () => {
      const folder = await service.createFolder('To Delete');
      mockPermissionService.seedPermission({
        id: 'perm-1',
        granteeId: 'PEER-1',
        scopeType: 'folder',
        scopeId: folder.id,
        level: 'read',
      });
      mockPermissionService.seedPermission({
        id: 'perm-2',
        granteeId: 'PEER-2',
        scopeType: 'folder',
        scopeId: folder.id,
        level: 'write',
      });

      await service.deleteFolder(folder.id);

      const perms = await mockPermissionService.getGrantsForItem(
        'folder',
        folder.id,
      );
      expect(perms).toHaveLength(0);
    });
  });
});
