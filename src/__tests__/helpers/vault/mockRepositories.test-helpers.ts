/**
 * Mock Repositories for Vault Tests
 *
 * Provides in-memory implementations of vault repositories
 * for unit testing without database dependencies.
 */

import type {
  IVaultFolder,
  IFolderItem,
  IVersionSnapshot,
  IVersionHistorySummary,
  ShareableContentType,
} from '@/types/vault';

// =============================================================================
// Mock Folder Repository
// =============================================================================

export class MockVaultFolderRepository {
  private folders: Map<string, IVaultFolder> = new Map();
  private folderItems: Map<string, IFolderItem[]> = new Map();
  private idCounter = 0;

  createFolder = async (
    name: string,
    options?: { description?: string; parentId?: string; isShared?: boolean },
  ): Promise<IVaultFolder> => {
    const id = `folder-mock-${++this.idCounter}`;
    const now = new Date().toISOString();
    const folder: IVaultFolder = {
      id,
      name,
      description: options?.description ?? null,
      parentId: options?.parentId ?? null,
      createdAt: now,
      updatedAt: now,
      itemCount: 0,
      isShared: options?.isShared ?? false,
    };
    this.folders.set(id, folder);
    this.folderItems.set(id, []);
    return folder;
  };

  getFolderById = async (id: string): Promise<IVaultFolder | null> => {
    return this.folders.get(id) ?? null;
  };

  getRootFolders = async (): Promise<IVaultFolder[]> => {
    return Array.from(this.folders.values()).filter((f) => f.parentId === null);
  };

  getChildFolders = async (parentId: string): Promise<IVaultFolder[]> => {
    return Array.from(this.folders.values()).filter(
      (f) => f.parentId === parentId,
    );
  };

  getAllFolders = async (): Promise<IVaultFolder[]> => {
    return Array.from(this.folders.values());
  };

  getSharedFolders = async (): Promise<IVaultFolder[]> => {
    return Array.from(this.folders.values()).filter((f) => f.isShared);
  };

  updateFolderName = async (id: string, name: string): Promise<boolean> => {
    const folder = this.folders.get(id);
    if (!folder) return false;
    folder.name = name;
    folder.updatedAt = new Date().toISOString();
    return true;
  };

  updateFolderDescription = async (
    id: string,
    description: string | null,
  ): Promise<boolean> => {
    const folder = this.folders.get(id);
    if (!folder) return false;
    folder.description = description;
    folder.updatedAt = new Date().toISOString();
    return true;
  };

  moveFolder = async (
    id: string,
    newParentId: string | null,
  ): Promise<boolean> => {
    const folder = this.folders.get(id);
    if (!folder) return false;
    folder.parentId = newParentId;
    folder.updatedAt = new Date().toISOString();
    return true;
  };

  setFolderShared = async (id: string, isShared: boolean): Promise<boolean> => {
    const folder = this.folders.get(id);
    if (!folder) return false;
    folder.isShared = isShared;
    folder.updatedAt = new Date().toISOString();
    return true;
  };

  deleteFolder = async (id: string): Promise<boolean> => {
    this.folderItems.delete(id);
    return this.folders.delete(id);
  };

  addItemToFolder = async (
    folderId: string,
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    const items = this.folderItems.get(folderId) ?? [];
    const exists = items.some(
      (i) => i.itemId === itemId && i.itemType === itemType,
    );
    if (!exists) {
      items.push({
        folderId,
        itemId,
        itemType,
        assignedAt: new Date().toISOString(),
      });
      this.folderItems.set(folderId, items);
      const folder = this.folders.get(folderId);
      if (folder) folder.itemCount = items.length;
    }
    return true;
  };

  removeItemFromFolder = async (
    folderId: string,
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    const items = this.folderItems.get(folderId) ?? [];
    const newItems = items.filter(
      (i) => !(i.itemId === itemId && i.itemType === itemType),
    );
    this.folderItems.set(folderId, newItems);
    const folder = this.folders.get(folderId);
    if (folder) folder.itemCount = newItems.length;
    return items.length !== newItems.length;
  };

  getFolderItems = async (folderId: string): Promise<IFolderItem[]> => {
    return this.folderItems.get(folderId) ?? [];
  };

  getItemFolders = async (
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<IVaultFolder[]> => {
    const result: IVaultFolder[] = [];
    this.folderItems.forEach((items, folderId) => {
      if (items.some((i) => i.itemId === itemId && i.itemType === itemType)) {
        const folder = this.folders.get(folderId);
        if (folder) result.push(folder);
      }
    });
    return result;
  };

  moveItem = async (
    itemId: string,
    itemType: ShareableContentType,
    fromFolderId: string,
    toFolderId: string,
  ): Promise<boolean> => {
    await this.removeItemFromFolder(fromFolderId, itemId, itemType);
    return this.addItemToFolder(toFolderId, itemId, itemType);
  };

  removeItemFromAllFolders = async (
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<number> => {
    let count = 0;
    this.folderItems.forEach((items, folderId) => {
      const newItems = items.filter(
        (i) => !(i.itemId === itemId && i.itemType === itemType),
      );
      if (newItems.length !== items.length) {
        this.folderItems.set(folderId, newItems);
        const folder = this.folders.get(folderId);
        if (folder) folder.itemCount = newItems.length;
        count++;
      }
    });
    return count;
  };

  // Test helpers
  clear = (): void => {
    this.folders.clear();
    this.folderItems.clear();
    this.idCounter = 0;
  };

  seedFolder = (folder: IVaultFolder): void => {
    this.folders.set(folder.id, { ...folder });
    if (!this.folderItems.has(folder.id)) {
      this.folderItems.set(folder.id, []);
    }
  };

  seedFolderItem = (item: IFolderItem): void => {
    const items = this.folderItems.get(item.folderId) ?? [];
    items.push({ ...item });
    this.folderItems.set(item.folderId, items);
    const folder = this.folders.get(item.folderId);
    if (folder) folder.itemCount = items.length;
  };
}

// =============================================================================
// Mock Version History Repository
// =============================================================================

export class MockVersionHistoryRepository {
  private versions: Map<string, IVersionSnapshot> = new Map();
  private versionCounter = 0;

  saveVersion = async (
    contentType: ShareableContentType,
    itemId: string,
    content: string,
    contentHash: string,
    createdBy: string,
    message?: string,
  ): Promise<IVersionSnapshot> => {
    const existingVersions = await this.getVersions(itemId, contentType, 1000);
    const version = existingVersions.length + 1;
    const id = `version-${++this.versionCounter}`;

    const snapshot: IVersionSnapshot = {
      id,
      contentType,
      itemId,
      version,
      contentHash,
      content,
      createdAt: new Date().toISOString(),
      createdBy,
      message: message ?? null,
      sizeBytes: content.length,
    };

    this.versions.set(id, snapshot);
    return snapshot;
  };

  getVersions = async (
    itemId: string,
    contentType: ShareableContentType,
    limit = 50,
  ): Promise<IVersionSnapshot[]> => {
    return Array.from(this.versions.values())
      .filter((v) => v.itemId === itemId && v.contentType === contentType)
      .sort((a, b) => b.version - a.version)
      .slice(0, limit);
  };

  getVersion = async (
    itemId: string,
    contentType: ShareableContentType,
    version: number,
  ): Promise<IVersionSnapshot | null> => {
    return (
      Array.from(this.versions.values()).find(
        (v) =>
          v.itemId === itemId &&
          v.contentType === contentType &&
          v.version === version,
      ) ?? null
    );
  };

  getVersionById = async (id: string): Promise<IVersionSnapshot | null> => {
    return this.versions.get(id) ?? null;
  };

  getLatestVersion = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<IVersionSnapshot | null> => {
    const versions = await this.getVersions(itemId, contentType, 1);
    return versions[0] ?? null;
  };

  deleteVersion = async (id: string): Promise<boolean> => {
    return this.versions.delete(id);
  };

  deleteAllVersions = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<number> => {
    let count = 0;
    const entries = Array.from(this.versions.entries());
    for (const [id, v] of entries) {
      if (v.itemId === itemId && v.contentType === contentType) {
        this.versions.delete(id);
        count++;
      }
    }
    return count;
  };

  pruneOldVersions = async (
    itemId: string,
    contentType: ShareableContentType,
    keepCount: number,
  ): Promise<number> => {
    const versions = await this.getVersions(itemId, contentType, 1000);
    const toDelete = versions.slice(keepCount);
    for (const v of toDelete) {
      this.versions.delete(v.id);
    }
    return toDelete.length;
  };

  getCurrentVersionNumber = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<number> => {
    const versions = await this.getVersions(itemId, contentType, 1);
    return versions[0]?.version ?? 0;
  };

  getStorageUsed = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<number> => {
    const versions = await this.getVersions(itemId, contentType, 1000);
    return versions.reduce((sum, v) => sum + v.sizeBytes, 0);
  };

  getHistorySummary = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<IVersionHistorySummary | null> => {
    const versions = await this.getVersions(itemId, contentType, 1000);
    if (versions.length === 0) return null;

    return {
      itemId,
      contentType,
      currentVersion: versions[0].version,
      totalVersions: versions.length,
      oldestVersion: versions[versions.length - 1].createdAt,
      newestVersion: versions[0].createdAt,
      totalSizeBytes: versions.reduce((sum, v) => sum + v.sizeBytes, 0),
    };
  };

  // Test helpers
  clear = (): void => {
    this.versions.clear();
    this.versionCounter = 0;
  };

  seedVersion = (version: IVersionSnapshot): void => {
    this.versions.set(version.id, { ...version });
  };
}

// =============================================================================
// Mock Permission Service
// =============================================================================

export class MockPermissionService {
  private permissions: Map<
    string,
    {
      level: string;
      granteeId: string;
      scopeType: string;
      scopeId: string | null;
    }
  > = new Map();
  private idCounter = 0;

  grant = async (
    granteeId: string,
    scopeType: string,
    scopeId: string | null,
    level: string,
  ): Promise<{ success: boolean; id: string }> => {
    const id = `perm-mock-${++this.idCounter}`;
    this.permissions.set(id, { level, granteeId, scopeType, scopeId });
    return { success: true, id };
  };

  revoke = async (id: string): Promise<{ success: boolean }> => {
    return { success: this.permissions.delete(id) };
  };

  check = async (
    granteeId: string,
    scopeType: string,
    scopeId: string | null,
  ): Promise<{ hasAccess: boolean; level: string | null }> => {
    const allPerms = Array.from(this.permissions.values());
    for (const perm of allPerms) {
      if (
        perm.granteeId === granteeId &&
        perm.scopeType === scopeType &&
        perm.scopeId === scopeId
      ) {
        return { hasAccess: true, level: perm.level };
      }
    }
    return { hasAccess: false, level: null };
  };

  getGrantsForGrantee = async (granteeId: string): Promise<unknown[]> => {
    return Array.from(this.permissions.entries())
      .filter(([_, p]) => p.granteeId === granteeId)
      .map(([id, p]) => ({ id, ...p }));
  };

  getGrantsForItem = async (
    scopeType: string,
    scopeId: string,
  ): Promise<unknown[]> => {
    return Array.from(this.permissions.entries())
      .filter(([_, p]) => p.scopeType === scopeType && p.scopeId === scopeId)
      .map(([id, p]) => ({ id, ...p }));
  };

  revokeAllForItem = async (
    scopeType: string,
    scopeId: string,
  ): Promise<number> => {
    let count = 0;
    const entries = Array.from(this.permissions.entries());
    for (const [id, perm] of entries) {
      if (perm.scopeType === scopeType && perm.scopeId === scopeId) {
        this.permissions.delete(id);
        count++;
      }
    }
    return count;
  };

  // Test helpers
  clear = (): void => {
    this.permissions.clear();
    this.idCounter = 0;
  };
}
