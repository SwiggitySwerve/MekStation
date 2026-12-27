/**
 * @jest-environment node
 */

import Database from 'better-sqlite3';

import { PermissionRepository } from '@/services/vault/PermissionRepository';
import { PermissionService } from '@/services/vault/PermissionService';
import { VaultFolderRepository } from '@/services/vault/VaultFolderRepository';
import { VaultService } from '@/services/vault/VaultService';

import { mockContacts } from './vaultService.test-helpers';

let database: Database.Database;

jest.mock('@/services/persistence', () => ({
  getSQLiteService: () => ({
    initialize: jest.fn(),
    getDatabase: () => database,
  }),
}));

describe('VaultService', () => {
  let service: VaultService;
  let folderRepo: VaultFolderRepository;
  let permissionService: PermissionService;

  beforeEach(() => {
    database = new Database(':memory:');
    mockContacts.clear();
    folderRepo = new VaultFolderRepository();
    permissionService = new PermissionService(new PermissionRepository());
    service = new VaultService(folderRepo, permissionService);
  });

  afterEach(() => database.close());

  describe('Folder Management', () => {
    it('should create a folder', async () => {
      const folder = await service.createFolder('Test Folder');

      expect(folder).toBeDefined();
      expect(folder.name).toBe('Test Folder');
      expect(folder.parentId).toBeNull();
    });

    it('should create a folder with description', async () => {
      const folder = await service.createFolder('Test', {
        description: 'A test folder',
      });

      expect(folder.description).toBe('A test folder');
    });

    it('should get root folders', async () => {
      await service.createFolder('Root 1');
      await service.createFolder('Root 2');
      const parent = await service.createFolder('Parent');
      await service.createFolder('Child', { parentId: parent.id });

      const roots = await service.getRootFolders();

      expect(roots).toHaveLength(3);
    });

    it('should get child folders', async () => {
      const parent = await service.createFolder('Parent');
      await service.createFolder('Child 1', { parentId: parent.id });
      await service.createFolder('Child 2', { parentId: parent.id });

      const children = await service.getChildFolders(parent.id);

      expect(children).toHaveLength(2);
    });

    it('should rename a folder', async () => {
      const folder = await service.createFolder('Original');
      await service.renameFolder(folder.id, 'Renamed');

      const updated = await service.getFolder(folder.id);
      expect(updated?.name).toBe('Renamed');
    });

    it('should delete a folder', async () => {
      const folder = await service.createFolder('To Delete');
      await service.deleteFolder(folder.id);

      const found = await service.getFolder(folder.id);
      expect(found).toBeNull();
    });
  });

  describe('Item-Folder Assignments', () => {
    it('should remove item from folder', async () => {
      const folder = await service.createFolder('Units');
      await service.addItemToFolder(folder.id, 'unit-123', 'unit');
      await service.removeItemFromFolder(folder.id, 'unit-123', 'unit');

      const items = await service.getFolderItems(folder.id);
      expect(items).toHaveLength(0);
    });
  });

  describe('Folder Description', () => {
    it('should set folder description', async () => {
      const folder = await service.createFolder('Units');
      await service.setFolderDescription(folder.id, 'My units collection');

      const updated = await service.getFolder(folder.id);
      expect(updated?.description).toBe('My units collection');
    });
  });

  describe('All Folders', () => {
    it('should get all folders', async () => {
      await service.createFolder('Folder 1');
      await service.createFolder('Folder 2');
      const parent = await service.createFolder('Parent');
      await service.createFolder('Child', { parentId: parent.id });

      const all = await service.getAllFolders();
      expect(all).toHaveLength(4);
    });
  });

  describe('Sharing with Contacts', () => {
    it('should share folder with contact', async () => {
      const folder = await service.createFolder('Shared Folder');
      mockContacts.set('PEER-1234-ABCD', {
        id: 'contact-1',
        friendCode: 'PEER-1234-ABCD',
        nickname: 'TestUser',
        displayName: 'Test User',
      });

      const result = await service.shareFolderWithContact(
        folder.id,
        'PEER-1234-ABCD',
        'read',
      );

      expect(result).toBe(true);
      const updatedFolder = await service.getFolder(folder.id);
      expect(updatedFolder?.isShared).toBe(true);
    });

    it('should share category with contact', async () => {
      mockContacts.set('PEER-1234-ABCD', {
        id: 'contact-1',
        friendCode: 'PEER-1234-ABCD',
        nickname: 'Friend',
        displayName: 'Friendly User',
      });

      const result = await service.shareCategoryWithContact(
        'units',
        'PEER-1234-ABCD',
        'read',
      );

      expect(result).toBe(true);
    });
  });

  describe('Unsharing', () => {
    it('should mark folder as not shared when all permissions revoked', async () => {
      const folder = await service.createFolder('Shared Folder');
      await service.shareFolderWithContact(folder.id, 'PEER-1234-ABCD', 'read');
      await service.unshareFolder(folder.id, 'PEER-1234-ABCD');

      const updatedFolder = await service.getFolder(folder.id);
      expect(updatedFolder?.isShared).toBe(false);
    });
  });

  describe('Folder with Permissions', () => {
    it('should get folder with permission info', async () => {
      const folder = await service.createFolder('Shared Folder');
      await permissionService.grant({
        granteeId: 'PEER-1234-ABCD',
        granteeName: 'Test User',
        scopeType: 'folder',
        scopeId: folder.id,
        level: 'read',
      });

      const result = await service.getFolderWithPermissions(folder.id);

      expect(result).toBeDefined();
      expect(result?.sharedWith).toHaveLength(1);
      expect(result?.sharedWith[0].contactId).toBe('PEER-1234-ABCD');
      expect(result?.sharedWith[0].level).toBe('read');
    });

    it('should return null for non-existent folder', async () => {
      const result = await service.getFolderWithPermissions('non-existent');
      expect(result).toBeNull();
    });
  });

  describe('Shared Folders', () => {
    it('should get shared folders', async () => {
      const folder1 = await service.createFolder('Folder 1');
      await service.createFolder('Folder 2');
      await folderRepo.setFolderShared(folder1.id, true);

      const shared = await service.getSharedFolders();

      expect(shared).toHaveLength(1);
      expect(shared[0].id).toBe(folder1.id);
    });
  });

  describe('Bulk Operations', () => {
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
      await permissionService.grant({
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'folder',
        scopeId: 'folder-1',
        level: 'read',
      });
      await permissionService.grant({
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'item',
        scopeId: 'unit:unit-1',
        level: 'write',
      });

      const revoked = await service.revokeAllForContact('PEER-1234-ABCD');

      expect(revoked).toBe(2);
    });

    it('should update permission level for all contact shares', async () => {
      await permissionService.grant({
        granteeId: 'PEER-1234-ABCD',
        scopeType: 'folder',
        scopeId: 'folder-1',
        level: 'read',
      });
      await permissionService.grant({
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
    it('should revoke permissions when deleting folder', async () => {
      const folder = await service.createFolder('To Delete');
      await permissionService.grant({
        granteeId: 'PEER-1',
        scopeType: 'folder',
        scopeId: folder.id,
        level: 'read',
      });
      await permissionService.grant({
        granteeId: 'PEER-2',
        scopeType: 'folder',
        scopeId: folder.id,
        level: 'write',
      });

      await service.deleteFolder(folder.id);

      const perms = await permissionService.getGrantsForItem(
        'folder',
        folder.id,
      );
      expect(perms).toHaveLength(0);
    });
  });
});
