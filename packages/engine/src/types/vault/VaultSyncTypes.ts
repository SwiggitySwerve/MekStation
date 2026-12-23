/**
 * Vault Sync Types
 *
 * Change log, sync state, P2P transport type definitions.
 */

import type { ShareableContentType } from './VaultCoreTypes';

// =============================================================================
// Change Log Types
// =============================================================================

export type ChangeType = 'create' | 'update' | 'delete' | 'move';

export interface IChangeLogEntry {
  id: string;
  changeType: ChangeType;
  contentType: ShareableContentType | 'folder';
  itemId: string;
  timestamp: string;
  version: number;
  contentHash: string | null;
  data: string | null;
  synced: boolean;
  sourceId: string | null;
}

export interface IStoredChangeLogEntry {
  id: string;
  change_type: ChangeType;
  content_type: ShareableContentType | 'folder';
  item_id: string;
  timestamp: string;
  version: number;
  content_hash: string | null;
  data: string | null;
  synced: number;
  source_id: string | null;
}

// =============================================================================
// Sync State Types
// =============================================================================

export interface ISyncState {
  peerId: string;
  lastVersion: number;
  lastSyncAt: string | null;
  status: 'idle' | 'syncing' | 'error';
  pendingOutbound: number;
  pendingInbound: number;
}

export interface ISyncConflict {
  id: string;
  contentType: ShareableContentType | 'folder';
  itemId: string;
  itemName: string;
  localVersion: number;
  localHash: string;
  remoteVersion: number;
  remoteHash: string;
  remotePeerId: string;
  detectedAt: string;
  resolution: 'pending' | 'local' | 'remote' | 'merged' | 'forked';
}

// =============================================================================
// P2P Transport Types
// =============================================================================

export type P2PMessageType =
  | 'handshake'
  | 'handshake_ack'
  | 'sync_request'
  | 'sync_response'
  | 'change'
  | 'change_ack'
  | 'ping'
  | 'pong'
  | 'error';
