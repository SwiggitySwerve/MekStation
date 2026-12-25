/**
 * Vault Folder Repository
 *
 * Handles persistence of vault folders and folder-item assignments to SQLite.
 */

import type {
  IVaultFolder,
  IStoredVaultFolder,
  IFolderItem,
  IStoredFolderItem,
  ShareableContentType,
} from '@/types/vault';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { getSQLiteService } from '@/services/persistence';
import {
  VAULT_FOLDER_SCHEMA_SQL,
  rowToFolder,
  rowToFolderItem,
} from '@/services/vault/VaultFolderRepository.helpers';

// =============================================================================
// Repository
// =============================================================================

/**
 * Repository for vault folder persistence
 */
export class VaultFolderRepository {
  private initialized = false;

  /**
   * Initialize the repository (ensure tables exist)
   */
  readonly initialize = async (): Promise<void> => {
    if (this.initialized) return;

    const db = getSQLiteService();
    await db.initialize();

    db.getDatabase().exec(VAULT_FOLDER_SCHEMA_SQL);

    this.initialized = true;
  };

  // ===========================================================================
  // Folder CRUD
  // ===========================================================================

  /**
   * Create a new folder
   */
  readonly createFolder = async (
    name: string,
    options?: {
      description?: string;
      parentId?: string;
      isShared?: boolean;
    },
  ): Promise<IVaultFolder> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const id = `folder-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const stmt = db.prepare(`
      INSERT INTO vault_folders (
        id, name, description, parent_id, created_at, updated_at, item_count, is_shared
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      name,
      options?.description ?? null,
      options?.parentId ?? null,
      now,
      now,
      0,
      options?.isShared ? 1 : 0,
    );

    return {
      id,
      name,
      description: options?.description ?? null,
      parentId: options?.parentId ?? null,
      createdAt: now,
      updatedAt: now,
      itemCount: 0,
      isShared: options?.isShared ?? false,
    };
  };

  /**
   * Get folder by ID
   */
  readonly getFolderById = async (id: string): Promise<IVaultFolder | null> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const row = db
      .prepare('SELECT * FROM vault_folders WHERE id = ?')
      .get(id) as IStoredVaultFolder | undefined;

    return row ? rowToFolder(row) : null;
  };

  /**
   * Get all root folders (no parent)
   */
  readonly getRootFolders = async (): Promise<IVaultFolder[]> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare(
        'SELECT * FROM vault_folders WHERE parent_id IS NULL ORDER BY name',
      )
      .all() as IStoredVaultFolder[];

    return rows.map((row) => rowToFolder(row));
  };

  readonly getChildFolders = async (
    parentId: string,
  ): Promise<IVaultFolder[]> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare('SELECT * FROM vault_folders WHERE parent_id = ? ORDER BY name')
      .all(parentId) as IStoredVaultFolder[];

    return rows.map((row) => rowToFolder(row));
  };

  readonly getAllFolders = async (): Promise<IVaultFolder[]> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare('SELECT * FROM vault_folders ORDER BY name')
      .all() as IStoredVaultFolder[];

    return rows.map((row) => rowToFolder(row));
  };

  readonly getSharedFolders = async (): Promise<IVaultFolder[]> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare('SELECT * FROM vault_folders WHERE is_shared = 1 ORDER BY name')
      .all() as IStoredVaultFolder[];

    return rows.map((row) => rowToFolder(row));
  };

  /**
   * Update folder name
   */
  readonly updateFolderName = async (
    id: string,
    name: string,
  ): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    const result = db
      .prepare('UPDATE vault_folders SET name = ?, updated_at = ? WHERE id = ?')
      .run(name, now, id);

    return result.changes > 0;
  };

  /**
   * Update folder description
   */
  readonly updateFolderDescription = async (
    id: string,
    description: string | null,
  ): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    const result = db
      .prepare(
        'UPDATE vault_folders SET description = ?, updated_at = ? WHERE id = ?',
      )
      .run(description, now, id);

    return result.changes > 0;
  };

  /**
   * Move folder to new parent
   */
  readonly moveFolder = async (
    id: string,
    newParentId: string | null,
  ): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    // Prevent circular reference
    if (newParentId) {
      let parent = await this.getFolderById(newParentId);
      while (parent) {
        if (parent.id === id) {
          return false; // Would create circular reference
        }
        parent = parent.parentId
          ? await this.getFolderById(parent.parentId)
          : null;
      }
    }

    const result = db
      .prepare(
        'UPDATE vault_folders SET parent_id = ?, updated_at = ? WHERE id = ?',
      )
      .run(newParentId, now, id);

    return result.changes > 0;
  };

  /**
   * Set folder shared status
   */
  readonly setFolderShared = async (
    id: string,
    isShared: boolean,
  ): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    const result = db
      .prepare(
        'UPDATE vault_folders SET is_shared = ?, updated_at = ? WHERE id = ?',
      )
      .run(isShared ? 1 : 0, now, id);

    return result.changes > 0;
  };

  /**
   * Delete a folder (and all its items assignments)
   */
  readonly deleteFolder = async (id: string): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    // Move child folders to parent
    const folder = await this.getFolderById(id);
    if (folder) {
      db.prepare(
        'UPDATE vault_folders SET parent_id = ? WHERE parent_id = ?',
      ).run(folder.parentId, id);
    }

    const result = db.prepare('DELETE FROM vault_folders WHERE id = ?').run(id);

    return result.changes > 0;
  };

  // ===========================================================================
  // Folder Items
  // ===========================================================================

  /**
   * Add item to folder
   */
  readonly addItemToFolder = async (
    folderId: string,
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    try {
      db.prepare(`
        INSERT OR REPLACE INTO vault_folder_items (folder_id, item_id, item_type, assigned_at)
        VALUES (?, ?, ?, ?)
      `).run(folderId, itemId, itemType, now);

      // Update item count
      this.updateFolderItemCount(folderId);

      return true;
    } catch {
      return false;
    }
  };

  /**
   * Remove item from folder
   */
  readonly removeItemFromFolder = async (
    folderId: string,
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<boolean> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const result = db
      .prepare(
        'DELETE FROM vault_folder_items WHERE folder_id = ? AND item_id = ? AND item_type = ?',
      )
      .run(folderId, itemId, itemType);

    if (result.changes > 0) {
      this.updateFolderItemCount(folderId);
    }

    return result.changes > 0;
  };

  /**
   * Get all items in a folder
   */
  readonly getFolderItems = async (
    folderId: string,
  ): Promise<IFolderItem[]> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare(
        'SELECT * FROM vault_folder_items WHERE folder_id = ? ORDER BY assigned_at DESC',
      )
      .all(folderId) as IStoredFolderItem[];

    return rows.map((row) => rowToFolderItem(row));
  };

  /**
   * Get folders containing an item
   */
  readonly getItemFolders = async (
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<IVaultFolder[]> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare(`
        SELECT f.* FROM vault_folders f
        INNER JOIN vault_folder_items fi ON f.id = fi.folder_id
        WHERE fi.item_id = ? AND fi.item_type = ?
        ORDER BY f.name
      `)
      .all(itemId, itemType) as IStoredVaultFolder[];

    return rows.map((row) => rowToFolder(row));
  };

  /**
   * Remove all item assignments (when item is deleted)
   */
  readonly removeItemFromAllFolders = async (
    itemId: string,
    itemType: ShareableContentType,
  ): Promise<number> => {
    await this.initialize();
    const db = getSQLiteService().getDatabase();

    // Get affected folders first
    const folders = await this.getItemFolders(itemId, itemType);

    const result = db
      .prepare(
        'DELETE FROM vault_folder_items WHERE item_id = ? AND item_type = ?',
      )
      .run(itemId, itemType);

    // Update item counts
    for (const folder of folders) {
      this.updateFolderItemCount(folder.id);
    }

    return result.changes;
  };

  // ===========================================================================
  // Helper Methods
  // ===========================================================================

  /**
   * Update the item count for a folder
   */
  private updateFolderItemCount(folderId: string): void {
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE vault_folders 
      SET item_count = (
        SELECT COUNT(*) FROM vault_folder_items WHERE folder_id = ?
      ), updated_at = ?
      WHERE id = ?
    `).run(folderId, now, folderId);
  }
}

// =============================================================================
// Singleton
// =============================================================================

const vaultFolderRepositoryFactory: SingletonFactory<VaultFolderRepository> =
  createSingleton((): VaultFolderRepository => new VaultFolderRepository());

export function getVaultFolderRepository(): VaultFolderRepository {
  return vaultFolderRepositoryFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetVaultFolderRepository(): void {
  vaultFolderRepositoryFactory.reset();
}
