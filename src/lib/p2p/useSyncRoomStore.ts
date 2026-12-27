/**
 * Sync Room Store
 *
 * Zustand store for managing P2P sync room state.
 * Wraps the SyncProvider for React integration.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { isValidRoomCode, normalizeRoomCode } from '@/lib/p2p/roomCodes';

import {
  ISyncRoomState,
  ISyncRoomActions,
  ConnectionState,
  IPeer,
  ISyncRoomOptions,
  ISyncRoom,
} from './types';

// =============================================================================
// Store Type
// =============================================================================

type SyncRoomStore = ISyncRoomState & ISyncRoomActions;
type SyncProviderModule = typeof import('./SyncProvider');

let syncProviderPromise: Promise<SyncProviderModule> | null = null;

function loadSyncProvider(): Promise<SyncProviderModule> {
  syncProviderPromise ??= import('./SyncProvider');
  return syncProviderPromise;
}

/** The room fields while this player is in no room. */
const NO_ROOM: Pick<
  ISyncRoomState,
  'activeRoom' | 'connectionState' | 'peers' | 'localPeerId'
> = {
  activeRoom: null,
  connectionState: ConnectionState.Disconnected,
  peers: [],
  localPeerId: null,
};

// =============================================================================
// Store Implementation
// =============================================================================

export const useSyncRoomStore = create<SyncRoomStore>()(
  persist(
    (set, get) => {
      let syncEventsSubscribed = false;

      async function ensureSyncProvider(): Promise<SyncProviderModule> {
        const syncProvider = await loadSyncProvider();
        if (syncEventsSubscribed) {
          return syncProvider;
        }

        syncEventsSubscribed = true;
        syncProvider.onSyncEvent((event) => {
          switch (event.type) {
            case 'connected':
              // Connected always means "connected to the room we hold". A
              // late event for a room we left (or never held) must not
              // flip the UI to Connected with no room behind it.
              if (get().activeRoom?.roomCode !== event.roomCode) break;
              set({
                connectionState: ConnectionState.Connected,
                localPeerId: syncProvider.getLocalPeerId(),
              });
              // Update awareness with local name
              syncProvider.setLocalAwareness({ name: get().localPeerName });
              break;

            case 'disconnected':
              set(NO_ROOM);
              break;

            case 'reconnecting':
              // A retry keeps the room; only the connection is in flux.
              if (get().activeRoom) {
                set({ connectionState: ConnectionState.Connecting });
              }
              break;

            case 'peer-joined':
              set((state) => ({
                peers: [...state.peers, event.peer],
              }));
              break;

            case 'peer-left':
              set((state) => ({
                peers: state.peers.filter((p) => p.id !== event.peerId),
              }));
              break;

            case 'error':
              set({
                connectionState: ConnectionState.Error,
                error: event.message,
              });
              break;
          }
        });
        return syncProvider;
      }

      /** Creates or joins a room with `open` and takes it as the active one. */
      async function connect(
        open: (syncProvider: SyncProviderModule) => ISyncRoom,
        failureMessage: string,
      ): Promise<ISyncRoom> {
        try {
          set({ connectionState: ConnectionState.Connecting, error: null });

          const syncProvider = await ensureSyncProvider();
          const room = open(syncProvider);

          set({
            activeRoom: room,
            connectionState: ConnectionState.Connecting,
            localPeerId: syncProvider.getLocalPeerId(),
          });

          return room;
        } catch (error) {
          set({
            connectionState: ConnectionState.Error,
            error: error instanceof Error ? error.message : failureMessage,
          });
          throw error;
        }
      }

      return {
        // State
        ...NO_ROOM,
        error: null,
        localPeerName: 'Anonymous',

        // Actions
        createRoom: async (options?: ISyncRoomOptions) => {
          const room = await connect(
            (syncProvider) => syncProvider.createSyncRoom(options),
            'Failed to create room',
          );
          return room.roomCode;
        },

        joinRoom: async (roomCode: string, password?: string) => {
          const normalized = normalizeRoomCode(roomCode);
          if (!isValidRoomCode(normalized)) {
            set({ error: 'Invalid room code' });
            throw new Error('Invalid room code');
          }

          await connect(
            (syncProvider) => syncProvider.joinSyncRoom(normalized, password),
            'Failed to join room',
          );
        },

        leaveRoom: () => {
          // The provider can hold a room the store has already forgotten, so
          // leaving must not depend on the store's copy. Skip only when the
          // provider module was never loaded (nothing to leave).
          if (get().activeRoom || syncProviderPromise) {
            void ensureSyncProvider()
              .then((syncProvider) => syncProvider.leaveCurrentRoom())
              .catch((error: unknown) => {
                set({
                  connectionState: ConnectionState.Error,
                  error:
                    error instanceof Error
                      ? error.message
                      : 'Failed to leave room',
                });
              });
          }
          set(NO_ROOM);
        },

        setLocalPeerName: (name: string) => {
          set({ localPeerName: name });
          // Update awareness if connected
          if (get().activeRoom) {
            void ensureSyncProvider()
              .then((syncProvider) => syncProvider.setLocalAwareness({ name }))
              .catch((error: unknown) => {
                set({
                  connectionState: ConnectionState.Error,
                  error:
                    error instanceof Error
                      ? error.message
                      : 'Failed to update local awareness',
                });
              });
          }
        },

        clearError: () => {
          set({ error: null });
        },
      };
    },
    {
      name: 'mekstation-sync-room',
      storage: createJSONStorage(() => window.localStorage),
      partialize: (state) => ({
        localPeerName: state.localPeerName,
      }),
    },
  ),
);

// =============================================================================
// Selector Hooks
// =============================================================================

export function useSyncRoomSelector<T>(
  selector: (state: SyncRoomStore) => T,
): T {
  return useSyncRoomStore(selector);
}

/**
 * Get the current room code.
 */
export function useRoomCode(): string | null {
  return useSyncRoomSelector((state) => state.activeRoom?.roomCode ?? null);
}

/**
 * Get the connection state.
 */
export function useConnectionState(): ConnectionState {
  return useSyncRoomSelector((state) => state.connectionState);
}

/**
 * Get the connected peers.
 */
export function usePeers(): readonly IPeer[] {
  return useSyncRoomSelector((state) => state.peers);
}
