/** An in-memory version history store, and unit contents for its versions. */

import type {
  IVersionSnapshot,
  IVersionHistorySummary,
  ShareableContentType,
} from '@/types/vault';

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

  getOldestVersion = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<IVersionSnapshot | null> => {
    const versions = await this.getVersions(itemId, contentType, Infinity);
    return versions[versions.length - 1] ?? null;
  };

  getVersionCount = async (
    itemId: string,
    contentType: ShareableContentType,
  ): Promise<number> => {
    return (await this.getVersions(itemId, contentType, Infinity)).length;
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

export const mockUnitContent = JSON.stringify({
  id: 'unit-atlas-1',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  techBase: 'Inner Sphere',
  armor: { total: 304 },
  weapons: [
    { name: 'AC/20', location: 'RT' },
    { name: 'LRM 20', location: 'LT' },
  ],
});

export const mockUnitContentV2 = JSON.stringify({
  id: 'unit-atlas-1',
  chassis: 'Atlas',
  model: 'AS7-D-DC',
  tonnage: 100,
  techBase: 'Inner Sphere',
  armor: { total: 304 },
  weapons: [
    { name: 'AC/20', location: 'RT' },
    { name: 'LRM 20', location: 'LT' },
    { name: 'Medium Laser', location: 'CT' },
  ],
  notes: 'Command variant',
});
