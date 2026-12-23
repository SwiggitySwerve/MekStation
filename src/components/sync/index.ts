/**
 * Sync Components
 *
 * UI components for P2P vault synchronization.
 *
 * @example
 * ```tsx
 * import {
 *   SyncStatusIndicator,
 *   PeerList,
 *   RoomCodeDialog,
 * } from '@/components/sync';
 *
 * // In header bar
 * <SyncStatusIndicator
 *   connectionState={connectionState}
 *   peerCount={peerCount}
 *   onClick={openDialog}
 * />
 * ```
 */

export { SyncStatusIndicator } from './SyncStatusIndicator';
export { PeerList } from './PeerList';
export { RoomCodeDialog } from './RoomCodeDialog';
