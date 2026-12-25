/**
 * P2P Vault Sync Module
 *
 * Provides peer-to-peer synchronization for vault items using
 * WebRTC (via y-webrtc) and CRDTs (via Yjs).
 */

// Room Codes
export { normalizeRoomCode } from '@/lib/p2p/roomCodes';

// Sync Provider
export { getLocalPeerId } from './SyncProvider';

export {
  createGameSessionChannel,
  type IGameSessionChannel,
} from './gameSessionChannel';

export {
  getGameSessionAwarenessStates,
  joinLocalPeerAsGuest,
  promoteLocalPeerToHost,
} from './gameSessionRoles';

export { createLobbyChannel } from './lobbyChannel';

export {
  MatchLogStorageUnavailableError,
  matchLogStorage,
  type IMatchMetadataRecord,
} from '@/lib/p2p/matchLogStorage';

export {
  reconcileMatchLogMirror,
  type MatchLogPrefixVerdict,
} from '@/lib/p2p/matchLogPrefix';
