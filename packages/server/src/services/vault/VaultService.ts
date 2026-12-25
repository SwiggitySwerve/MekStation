import type {
  IVaultFolder,
  IFolderItem,
  ShareableContentType,
  PermissionLevel,
  ContentCategory,
  IPermissionGrant,
} from '@/types/vault';

import { createSingleton } from '@/services/core/createSingleton';
import * as publicOps from '@/services/vault/VaultService.public';

import {
  type PermissionService,
  getPermissionService,
} from './PermissionService';
import {
  type VaultFolderRepository,
  getVaultFolderRepository,
} from './VaultFolderRepository';
import * as bulkOps from './VaultService.bulk';
import * as sharingOps from './VaultService.sharing';

export interface IFolderWithPermissions extends IVaultFolder {
  sharedWith: Array<{
    contactId: string;
    contactName: string;
    level: PermissionLevel;
  }>;
}

export class VaultService {
  private folderRepo: VaultFolderRepository;
  private permissionService: PermissionService;

  constructor(
    folderRepo?: VaultFolderRepository,
    permissionService?: PermissionService,
  ) {
    this.folderRepo = folderRepo ?? getVaultFolderRepository();
    this.permissionService = permissionService ?? getPermissionService();
  }

  readonly createFolder = async (
    name: string,
    options?: { description?: string; parentId?: string },
  ): Promise<IVaultFolder> => {
    return this.folderRepo.createFolder(name, options);
  };

  readonly getFolder = async (id: string): Promise<IVaultFolder | null> => {
    return this.folderRepo.getFolderById(id);
  };

  readonly getRootFolders = async (): Promise<IVaultFolder[]> => {
    return this.folderRepo.getRootFolders();
  };

  readonly getChildFolders = async (
    parentId: string,
  ): Promise<IVaultFolder[]> => {
    return this.folderRepo.getChildFolders(parentId);
  };

  readonly getAllFolders = async (): Promise<IVaultFolder[]> => {
    return this.folderRepo.getAllFolders();
  };

  readonly renameFolder = async (
    id: string,
    name: string,
  ): Promise<boolean> => {
    return this.folderRepo.updateFolderName(id, name);
  };

  readonly setFolderDescription = async (
    id: string,
    description: string | null,
  ): Promise<boolean> => {
    return this.folderRepo.updateFolderDescription(id, description);
  };

  readonly moveFolder = async (
    id: string,
    newParentId: string | null,
  ): Promise<boolean> => {
    return this.folderRepo.moveFolder(id, newParentId);
  };

  readonly deleteFolder = async (id: string): Promise<boolean> => {
    await this.permissionService.revokeAllForItem('folder', id);
    return this.folderRepo.deleteFolder(id);
  };

  readonly addItemToFolder = async (
    folderId: string,
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    return this.folderRepo.addItemToFolder(folderId, itemId, itemType);
  };

  readonly removeItemFromFolder = async (
    folderId: string,
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    return this.folderRepo.removeItemFromFolder(folderId, itemId, itemType);
  };

  readonly getFolderItems = async (
    folderId: string,
  ): Promise<IFolderItem[]> => {
    return this.folderRepo.getFolderItems(folderId);
  };

  readonly removeItemFromAllFolders = async (
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<number> => {
    return this.folderRepo.removeItemFromAllFolders(itemId, itemType);
  };

  readonly shareFolderWithContact = async (
    folderId: string,
    contactFriendCode: string,
    level: PermissionLevel,
  ): Promise<boolean> => {
    return sharingOps.shareFolderWithContact(
      this.folderRepo,
      this.permissionService,
      folderId,
      contactFriendCode,
      level,
    );
  };

  readonly shareCategoryWithContact = async (
    category: ContentCategory,
    contactFriendCode: string,
    level: PermissionLevel,
  ): Promise<boolean> => {
    return sharingOps.shareCategoryWithContact(
      this.permissionService,
      category,
      contactFriendCode,
      level,
    );
  };

  readonly unshareFolder = async (
    folderId: string,
    contactFriendCode: string,
  ): Promise<boolean> => {
    return sharingOps.unshareFolder(
      this.folderRepo,
      this.permissionService,
      folderId,
      contactFriendCode,
    );
  };

  readonly getFolderWithPermissions = async (
    id: string,
  ): Promise<IFolderWithPermissions | null> => {
    const folder = await this.folderRepo.getFolderById(id);
    if (!folder) return null;

    const sharedWith = await sharingOps.getFolderPermissions(
      this.permissionService,
      id,
    );

    return { ...folder, sharedWith };
  };

  readonly getSharedFolders = async (): Promise<IVaultFolder[]> => {
    return this.folderRepo.getSharedFolders();
  };

  readonly shareFolderWithContacts = async (
    folderId: string,
    contacts: Array<{ friendCode: string; level: PermissionLevel }>,
  ): Promise<{ success: number; failed: number }> => {
    return bulkOps.shareFolderWithContacts(
      this.folderRepo,
      this.permissionService,
      folderId,
      contacts,
    );
  };

  readonly shareItemsWithContact = async (
    items: Array<{ itemId: string; itemType: ShareableContentType }>,
    contactFriendCode: string,
    level: PermissionLevel,
  ): Promise<{ success: number; failed: number }> => {
    return bulkOps.shareItemsWithContact(
      this.permissionService,
      items,
      contactFriendCode,
      level,
    );
  };

  readonly shareFolderContentsWithContact = async (
    folderId: string,
    contactFriendCode: string,
    level: PermissionLevel,
  ): Promise<{ folderShared: boolean; itemsShared: number }> => {
    return bulkOps.shareFolderContentsWithContact(
      this.folderRepo,
      this.permissionService,
      folderId,
      contactFriendCode,
      level,
    );
  };

  readonly revokeAllForContact = async (
    contactFriendCode: string,
  ): Promise<number> => {
    return this.permissionService.revokeAllForGrantee(contactFriendCode);
  };

  readonly updateContactPermissionLevel = async (
    contactFriendCode: string,
    newLevel: PermissionLevel,
  ): Promise<number> => {
    return bulkOps.updateContactPermissionLevel(
      this.permissionService,
      contactFriendCode,
      newLevel,
    );
  };

  readonly makePublic = async (
    itemId: string,
    itemType: ShareableContentType,
    level: PermissionLevel = 'read',
  ): Promise<boolean> => {
    return publicOps.makePublic(
      this.permissionService,
      itemId,
      itemType,
      level,
    );
  };

  readonly makeFolderPublic = async (
    folderId: string,
    level: PermissionLevel = 'read',
  ): Promise<boolean> => {
    return publicOps.makeFolderPublic(
      this.folderRepo,
      this.permissionService,
      folderId,
      level,
    );
  };

  readonly makeCategoryPublic = async (
    category: ContentCategory,
    level: PermissionLevel = 'read',
  ): Promise<boolean> => {
    return publicOps.makeCategoryPublic(
      this.permissionService,
      category,
      level,
    );
  };

  readonly removePublicAccess = async (
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    return publicOps.removePublicAccess(
      this.permissionService,
      itemId,
      itemType,
    );
  };

  readonly removeFolderPublicAccess = async (
    folderId: string,
  ): Promise<boolean> => {
    return publicOps.removeFolderPublicAccess(
      this.folderRepo,
      this.permissionService,
      folderId,
    );
  };

  readonly getPublicItems = async (): Promise<IPermissionGrant[]> => {
    return this.permissionService.getGrantsForGrantee('public');
  };
}

const vaultServiceFactory = createSingleton(() => new VaultService());
export const getVaultService = (): VaultService => vaultServiceFactory.get();
