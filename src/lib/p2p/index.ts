/**
 * P2P Vault Sync Module
 *
 * Provides peer-to-peer synchronization for vault items using
 * WebRTC (via y-webrtc) and CRDTs (via Yjs).
 *
 * @example
 * ```tsx
 * import { useSyncRoomStore } from '@/lib/p2p';
 *
 * function SyncPanel() {
 *   const createRoom = useSyncRoomStore((state) => state.createRoom);
 *
 *   // Create or join a room
 * }
 * ```
 */

// Types
export {
  ConnectionState,
  SyncState,
  type IPeer,
  type ISyncRoom,
  type ISyncRoomOptions,
  type ISyncableVaultItem,
  type ISyncMetadata,
  type SyncableItemType,
  type SyncEvent,
  type SyncEventListener,
  P2P_CONFIG,
} from './types';

// Room Codes
export {
  generateRoomCode,
  formatRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  parseRoomCode,
  getRoomCodeHint,
  getRoomCodePlaceholder,
} from '@/lib/p2p/roomCodes';

// Sync Provider
export {
  createSyncRoom,
  joinSyncRoom,
  destroySyncRoom,
  leaveCurrentRoom,
  getActiveRoom,
  hasActiveRoom,
  getConnectionState,
  getConnectedPeerCount,
  getLocalPeerId,
  setLocalAwareness,
  getAllAwarenessStates,
  getYDoc,
  getYMap,
  getYArray,
  onSyncEvent,
  // Retry management
  getRetryState,
  cancelReconnect,
} from './SyncProvider';

// Stores
export {
  useSyncRoomStore,
  useRoomCode,
  useConnectionState,
  usePeers,
  usePeerCount,
  useIsConnected,
  useLocalPeerName,
  useSyncRoomSelector,
} from './useSyncRoomStore';

export {
  GAME_SESSION_EVENTS_ARRAY,
  applyReplayStreamEvents,
  broadcastEvent,
  broadcastIntent,
  broadcastRejection,
  createReconnectRequestEnvelope,
  createGameSessionChannel,
  deserializeGameSessionEnvelope,
  getReplayEventsAfterSeq,
  isGameIntent,
  onPeerEvent,
  onPeerIntent,
  onPeerRejection,
  serializeGameSessionEnvelope,
  tryDeserializeGameSessionEnvelope,
  type GameSessionChannelEnvelope,
  type GameSessionChannelLogger,
  type IGameEventEnvelope,
  type IGameIntentEnvelope,
  type IGameSessionChannel,
  type IGameSessionChannelOptions,
  type IPeerRejectedEnvelope,
  type IReconnectRejectEnvelope,
  type IReconnectRequestEnvelope,
  type IReplayStreamEnvelope,
  type MatchLogPersistence,
  type PeerEventCallback,
  type PeerIntentCallback,
  type PeerRejectedCallback,
  type ReconnectRejectCallback,
  type ReplayStreamCallback,
} from './gameSessionChannel';

export {
  GAME_SESSION_AWARENESS_FIELD,
  getGameSessionAwarenessStates,
  joinLocalPeerAsGuest,
  onGameSessionLifecycleEvent,
  promoteLocalPeerToHost,
  type GameSessionLifecycleEvent,
  type GameSessionPeerRole,
  type IGameSessionAwarenessAdapter,
  type IGameSessionAwarenessState,
  type IGameSessionRoleOptions,
} from './gameSessionRoles';

export {
  LOBBY_MAP_NAME,
  LOBBY_STATE_KEY,
  createLobbyChannel,
  readLobbyState,
  type ILobbyChannel,
  type ILobbyChannelOptions,
  type ILobbyChannelResult,
  type LobbyRejectionCallback,
  type LobbyRejectionReason,
  type LobbyStateCallback,
} from './lobbyChannel';

export {
  buildActivateMovementEnhancementIntent,
  buildConcedeIntent,
  buildDeclareAttackIntent,
  buildDeclareMovementIntent,
  buildDeclarePhysicalIntent,
  buildEjectIntent,
  buildEndPhaseIntent,
  buildGoProneIntent,
  buildStandIntent,
  buildWithdrawIntent,
  translateIntentToEvents,
  type IActivateMovementEnhancementIntentPayload,
  type IConcedeIntentPayload,
  type IDeclareAttackIntentPayload,
  type IDeclareMovementIntentPayload,
  type IDeclarePhysicalIntentPayload,
  type IEjectIntentPayload,
  type IEndPhaseIntentPayload,
  type IGoProneIntentPayload,
  type IIntentCommandTranslation,
  type IIntentRejection,
  type IIntentTranslation,
  type IIntentTranslationAuthorityContext,
  type IStandIntentPayload,
  type IWithdrawIntentPayload,
  type IntentTranslationCommand,
  type IntentRejectionReason,
  type IntentTranslationResult,
} from '@/lib/p2p/intentTranslation';

export {
  createHostIntentRouter,
  type HostIntentRouterResult,
  type IHostIntentBufferState,
  type IHostIntentRouter,
  type IHostIntentRouterAdapter,
} from '@/lib/p2p/hostIntentRouter';

export {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_RETENTION_MS,
  MATCH_LOG_STORES,
  MatchLogStorage,
  MatchLogStorageError,
  MatchLogStorageUnavailableError,
  appendMatchEvent,
  flushMatchLogWrites,
  getEventsForMatch,
  getLastSequence,
  getMatchMetadata,
  markMatchCompleted,
  matchLogStorage,
  migrateMatchLogDatabase,
  purgeOldMatches,
  upsertMatchMetadata,
  type IMatchEventRecord,
  type IMatchLogFlushInfo,
  type IMatchLogStorageOptions,
  type IMatchMetadataRecord,
  type IMatchMetadataUpsert,
  type IPurgeOldMatchesResult,
  type MatchLogStatus,
  type MatchLogStoreName,
} from '@/lib/p2p/matchLogStorage';

export {
  reconcileMatchLogMirror,
  verifyMatchLogPrefix,
  type IMatchLogPrefixEvent,
  type MatchLogPrefixStorage,
  type MatchLogPrefixVerdict,
} from '@/lib/p2p/matchLogPrefix';
