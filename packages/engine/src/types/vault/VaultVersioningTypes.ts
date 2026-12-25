/**
 * Vault Versioning Types
 *
 * Version history type definitions.
 */

import type { ShareableContentType } from './VaultCoreTypes';

// =============================================================================
// Version History Types
// =============================================================================

export interface IVersionSnapshot {
  id: string;
  contentType: ShareableContentType;
  itemId: string;
  version: number;
  contentHash: string;
  content: string;
  createdAt: string;
  createdBy: string;
  message: string | null;
  sizeBytes: number;
}

export interface IStoredVersionSnapshot {
  id: string;
  content_type: ShareableContentType;
  item_id: string;
  version: number;
  content_hash: string;
  content: string;
  created_at: string;
  created_by: string;
  message: string | null;
  size_bytes: number;
}

export interface IVersionDiff {
  fromVersion: number;
  toVersion: number;
  contentType: ShareableContentType;
  itemId: string;
  changedFields: string[];
  /**
   * Intentionally typed as Record<string, unknown>:
   * Represents arbitrary JSON diff data where field names/types vary by content type.
   */
  additions: Record<string, unknown>;
  /**
   * Intentionally typed as Record<string, unknown>:
   * Represents arbitrary JSON diff data where field names/types vary by content type.
   */
  deletions: Record<string, unknown>;
  modifications: Record<string, { from: unknown; to: unknown }>;
}

export interface IVersionHistorySummary {
  itemId: string;
  contentType: ShareableContentType;
  currentVersion: number;
  totalVersions: number;
  oldestVersion: string | null;
  newestVersion: string | null;
  totalSizeBytes: number;
}
