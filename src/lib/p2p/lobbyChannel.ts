import type * as Y from 'yjs';

import {
  canLaunchLobby,
  createInitialLobbyState,
  getLobbyReadyBlockReason,
  getLobbyOwnerForSide,
  getLobbySideForPeer,
  parseLobbyState,
  type ILobbyState,
  type ILoadout,
  type IMapConfig,
  type LobbyHostSide,
  type LobbySide,
} from '@/types/gameplay/GameLobbyInterfaces';

import type { IPeerRejectedEnvelope } from './gameSessionChannel';

import { getLocalPeerId, getYMap, requireLocalPeerId } from './SyncProvider';

export const LOBBY_MAP_NAME = 'lobby';
export const LOBBY_STATE_KEY = 'state';

export type LobbyRejectionReason =
  | 'unauthorized-slot'
  | 'host-only'
  | 'invalid-state'
  | 'invalid-loadout'
  | 'lobby-full'
  | 'lobby-closed'
  | 'match-started'
  | 'not-ready'
  | 'unknown-peer';

export interface ILobbyChannelResult {
  readonly ok: boolean;
  readonly state: ILobbyState | null;
  readonly reason?: LobbyRejectionReason;
}

export type LobbyStateCallback = (state: ILobbyState | null) => void;
export type LobbyRejectionCallback = (envelope: IPeerRejectedEnvelope) => void;

export interface ILobbyChannel {
  readonly getState: () => ILobbyState | null;
  readonly initializeHost: (hostPeerId?: string) => ILobbyState;
  readonly joinGuest: (guestPeerId?: string) => ILobbyChannelResult;
  readonly updateLoadout: (
    side: LobbySide,
    loadout: ILoadout,
  ) => ILobbyChannelResult;
  readonly updateMapConfig: (config: IMapConfig) => ILobbyChannelResult;
  readonly setReady: (peerId: string, ready: boolean) => ILobbyChannelResult;
  readonly setHostSide: (hostSide: LobbyHostSide) => ILobbyChannelResult;
  readonly launch: (matchId?: string) => ILobbyChannelResult;
  /**
   * React to a peer disappearing from the sync room before the match has
   * launched.
   *
   * - If the disconnected peer was the host: marks the lobby `closed`
   *   so the guest UI can route back to the landing page.
   * - If the disconnected peer was the guest: clears `guestPeerId` and
   *   resets `guestReady` so the host falls back to "Waiting for
   *   opponent..." until a new guest joins.
   * - In both cases: resets both `ready` flags to `false` so a re-join
   *   doesn't inherit stale readiness.
   *
   * No-op once `matchId` is set — at that point the match has already
   * launched and the in-game reconnect grace window takes
   * over.
   */
  readonly handlePeerDisconnect: (peerId: string) => ILobbyChannelResult;
  readonly onStateChange: (callback: LobbyStateCallback) => () => void;
  readonly onPeerRejection: (callback: LobbyRejectionCallback) => () => void;
}

export interface ILobbyChannelOptions {
  readonly localPeerId?: string;
  readonly lobbyMap?: Y.Map<unknown>;
}

interface ILobbyRuntime {
  readonly options: ILobbyChannelOptions;
  readonly rejectionListeners: Set<LobbyRejectionCallback>;
}

export function createLobbyChannel(
  options: ILobbyChannelOptions = {},
): ILobbyChannel {
  const runtime: ILobbyRuntime = {
    options,
    rejectionListeners: new Set<LobbyRejectionCallback>(),
  };

  return {
    getState: () => readLobbyState(options),

    initializeHost: (hostPeerId?: string): ILobbyState =>
      initializeLobbyHost(runtime, hostPeerId),

    joinGuest: (guestPeerId?: string): ILobbyChannelResult =>
      joinLobbyGuest(runtime, guestPeerId),

    updateLoadout: (side: LobbySide, loadout: ILoadout): ILobbyChannelResult =>
      updateLobbyLoadout(runtime, side, loadout),

    updateMapConfig: (config: IMapConfig): ILobbyChannelResult =>
      updateLobbyHostSetting(runtime, 'lobby:updateMapConfig', {
        mapConfig: config,
      }),

    setReady: (peerId: string, ready: boolean): ILobbyChannelResult =>
      setLobbyReady(runtime, peerId, ready),

    setHostSide: (hostSide: LobbyHostSide): ILobbyChannelResult =>
      updateLobbyHostSetting(runtime, 'lobby:setHostSide', { hostSide }),

    launch: (matchId?: string): ILobbyChannelResult =>
      launchLobby(runtime, matchId),

    handlePeerDisconnect: (peerId: string): ILobbyChannelResult =>
      handleLobbyPeerDisconnect(runtime, peerId),

    onStateChange: (callback: LobbyStateCallback): (() => void) => {
      const lobbyMap = requireLobbyMap(options);
      const observer = (): void => {
        callback(readLobbyState(options));
      };
      lobbyMap.observe(observer);
      return () => lobbyMap.unobserve(observer);
    },

    onPeerRejection: (callback: LobbyRejectionCallback): (() => void) => {
      runtime.rejectionListeners.add(callback);
      return () => {
        runtime.rejectionListeners.delete(callback);
      };
    },
  };
}

function rejectLobbyIntent(
  runtime: ILobbyRuntime,
  intentId: string,
  reason: LobbyRejectionReason,
): ILobbyChannelResult {
  const envelope: IPeerRejectedEnvelope = {
    kind: 'peer-rejected',
    intentId,
    reason,
  };
  runtime.rejectionListeners.forEach((listener) => listener(envelope));
  return {
    ok: false,
    state: readLobbyState(runtime.options),
    reason,
  };
}

function writeLobbyState(
  runtime: ILobbyRuntime,
  state: ILobbyState,
): ILobbyChannelResult {
  const parsed = parseLobbyState(state);
  if (!parsed) {
    return rejectLobbyIntent(runtime, 'lobby:update', 'invalid-state');
  }
  requireLobbyMap(runtime.options).set(LOBBY_STATE_KEY, parsed);
  return { ok: true, state: parsed };
}

function initializeLobbyHost(
  runtime: ILobbyRuntime,
  hostPeerId?: string,
): ILobbyState {
  const state = createInitialLobbyState(
    hostPeerId ?? requireLocalPeerId(runtime.options),
  );
  requireLobbyMap(runtime.options).set(LOBBY_STATE_KEY, state);
  return state;
}

function joinLobbyGuest(
  runtime: ILobbyRuntime,
  guestPeerId?: string,
): ILobbyChannelResult {
  const state = readLobbyState(runtime.options);
  if (!state)
    return rejectLobbyIntent(runtime, 'lobby:joinGuest', 'invalid-state');
  if (state.closed)
    return rejectLobbyIntent(runtime, 'lobby:joinGuest', 'lobby-closed');

  const peerId = guestPeerId ?? requireLocalPeerId(runtime.options);
  if (state.hostPeerId === peerId) return { ok: true, state };
  if (state.guestPeerId && state.guestPeerId !== peerId) {
    return rejectLobbyIntent(runtime, 'lobby:joinGuest', 'lobby-full');
  }
  // The launch settled what both players were ready for.
  if (state.matchId) return { ok: true, state };

  return writeLobbyState(runtime, {
    ...state,
    guestPeerId: peerId,
    guestReady: false,
  });
}

/**
 * Runs an edit of the lobby, which only an open lobby that has not launched
 * takes; anything else is refused under the edit's intent id.
 */
function editOpenLobby(
  runtime: ILobbyRuntime,
  intentId: string,
  edit: (state: ILobbyState) => ILobbyChannelResult,
): ILobbyChannelResult {
  const state = readLobbyState(runtime.options);
  if (!state) return rejectLobbyIntent(runtime, intentId, 'invalid-state');
  if (state.matchId)
    return rejectLobbyIntent(runtime, intentId, 'match-started');
  if (state.closed) return rejectLobbyIntent(runtime, intentId, 'lobby-closed');
  return edit(state);
}

function updateLobbyLoadout(
  runtime: ILobbyRuntime,
  side: LobbySide,
  loadout: ILoadout,
): ILobbyChannelResult {
  const intentId = `lobby:updateLoadout:${side}`;
  return editOpenLobby(runtime, intentId, (state) => {
    const ownerPeerId = getLobbyOwnerForSide(state, side);
    if (!ownerPeerId || ownerPeerId !== requireLocalPeerId(runtime.options)) {
      return rejectLobbyIntent(runtime, intentId, 'unauthorized-slot');
    }

    return writeLobbyState(runtime, {
      ...state,
      hostLoadout: side === 'host' ? loadout : state.hostLoadout,
      guestLoadout: side === 'guest' ? loadout : state.guestLoadout,
      hostReady: side === 'host' ? false : state.hostReady,
      guestReady: side === 'guest' ? false : state.guestReady,
    });
  });
}

/** A setting only the host changes; it takes both players' ready back. */
function updateLobbyHostSetting(
  runtime: ILobbyRuntime,
  intentId: string,
  setting: Partial<Pick<ILobbyState, 'mapConfig' | 'hostSide'>>,
): ILobbyChannelResult {
  return editOpenLobby(runtime, intentId, (state) => {
    if (state.hostPeerId !== requireLocalPeerId(runtime.options)) {
      return rejectLobbyIntent(runtime, intentId, 'host-only');
    }
    return writeLobbyState(runtime, {
      ...state,
      ...setting,
      hostReady: false,
      guestReady: false,
    });
  });
}

function setLobbyReady(
  runtime: ILobbyRuntime,
  peerId: string,
  ready: boolean,
): ILobbyChannelResult {
  return editOpenLobby(runtime, 'lobby:setReady', (state) => {
    if (peerId !== requireLocalPeerId(runtime.options)) {
      return rejectLobbyIntent(runtime, 'lobby:setReady', 'unauthorized-slot');
    }

    const side = getLobbySideForPeer(state, peerId);
    if (!side)
      return rejectLobbyIntent(runtime, 'lobby:setReady', 'unknown-peer');
    if (ready && getLobbyReadyBlockReason(state, side) !== null) {
      return rejectLobbyIntent(runtime, 'lobby:setReady', 'invalid-loadout');
    }

    return writeLobbyState(runtime, {
      ...state,
      hostReady: side === 'host' ? ready : state.hostReady,
      guestReady: side === 'guest' ? ready : state.guestReady,
    });
  });
}

function launchLobby(
  runtime: ILobbyRuntime,
  matchId?: string,
): ILobbyChannelResult {
  const state = readLobbyState(runtime.options);
  if (!state)
    return rejectLobbyIntent(runtime, 'lobby:launch', 'invalid-state');
  if (state.matchId) return { ok: true, state };
  if (state.closed)
    return rejectLobbyIntent(runtime, 'lobby:launch', 'lobby-closed');
  if (state.hostPeerId !== requireLocalPeerId(runtime.options)) {
    return rejectLobbyIntent(runtime, 'lobby:launch', 'host-only');
  }
  if (!canLaunchLobby(state)) {
    return rejectLobbyIntent(runtime, 'lobby:launch', 'not-ready');
  }
  return writeLobbyState(runtime, {
    ...state,
    matchId: matchId ?? createMatchId(),
  });
}

function handleLobbyPeerDisconnect(
  runtime: ILobbyRuntime,
  peerId: string,
): ILobbyChannelResult {
  const state = readLobbyState(runtime.options);
  if (!state) {
    return rejectLobbyIntent(
      runtime,
      'lobby:handlePeerDisconnect',
      'invalid-state',
    );
  }
  if (state.matchId) return { ok: true, state };
  // A closed lobby has nothing left to clean up, and a peer that only sees
  // *itself* missing from awareness must never close the shared lobby.
  const localPeerId = runtime.options.localPeerId ?? getLocalPeerId();
  if (state.closed || peerId === localPeerId) return { ok: true, state };

  const isHost = state.hostPeerId === peerId;
  const isGuest = state.guestPeerId === peerId;
  if (!isHost && !isGuest) return { ok: true, state };

  return writeLobbyState(runtime, {
    ...state,
    ...(isHost ? { closed: true } : { guestPeerId: null }),
    hostReady: false,
    guestReady: false,
  });
}

export function readLobbyState(
  options: Pick<ILobbyChannelOptions, 'lobbyMap'> = {},
): ILobbyState | null {
  const state = requireLobbyMap(options).get(LOBBY_STATE_KEY);
  return parseLobbyState(state);
}

function requireLobbyMap(
  options: Pick<ILobbyChannelOptions, 'lobbyMap'>,
): Y.Map<unknown> {
  const lobbyMap = options.lobbyMap ?? getYMap<unknown>(LOBBY_MAP_NAME);

  if (!lobbyMap) {
    throw new Error('No active lobby Y.Map');
  }
  return lobbyMap;
}

function createMatchId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return `match-${Date.now().toString(36)}`;
}
