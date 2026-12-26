/**
 * The client half of a hosted match, wired the way the lobby page wires
 * it. Every frame a real `ServerMatchHost` writes to the viewer's socket
 * feeds a real `connect()` client through `connectMultiplayerSession`
 * (the session hook's own helpers), with plain state cells in place of
 * React state. The mirror is `buildMirrorSessionGated` over the hook's
 * mirror log, the value the lobby page renders from.
 */

import type { SetStateAction } from 'react';

import type {
  IClientLifecycleState,
  IClientWebSocket,
} from '@/lib/multiplayer/client';
import type {
  IMatchSocket,
  ServerMatchHost,
} from '@/lib/multiplayer/server/ServerMatchHost';
import type {
  GameEventType,
  GamePhase,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { connectMultiplayerSession } from '@/hooks/useMultiplayerSession.helpers';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';

export interface IWiredViewer {
  readonly serverSocket: IMatchSocket;
  /** Every frame the host wrote to this viewer, parsed. */
  readonly sent: IServerMessage[];
  /** The gated mirror's session, or null while it is pending or blocked. */
  readonly session: () => IGameSession | null;
  readonly phase: () => GamePhase | null;
  readonly mirrorEventIds: () => string[];
  readonly mirrorEventTypes: () => GameEventType[];
  readonly lifecycle: () => IClientLifecycleState;
  /** Disconnects the client and detaches the socket from the host. */
  readonly close: () => void;
}

export interface IWireViewerOptions {
  /**
   * When true, closing the server socket drops its readyState to CLOSED
   * (3), so the host stops writing to it. Otherwise it stays OPEN (1).
   */
  readonly readyStateFollowsClose?: boolean;
}

export interface IViewerJoin {
  /** The last sequence the client holds; omitted for a cold join. */
  readonly lastSeq?: number;
  /** The match id the join names; omitted means the host's own. */
  readonly requestedMatchId?: string;
}

/** A setter for hook state these suites never read. */
const ignoreState = (): void => undefined;

/** A React-state stand-in: holds one value and applies SetStateAction to it. */
function cell<T>(initial: T): {
  readonly get: () => T;
  readonly set: (action: SetStateAction<T>) => void;
} {
  let value = initial;
  return {
    get: () => value,
    set: (action) => {
      value =
        typeof action === 'function'
          ? (action as (previous: T) => T)(value)
          : action;
    },
  };
}

/**
 * Attaches a host socket whose every frame is delivered to a real client
 * connected through connectMultiplayerSession. The client's own
 * SessionJoin is not sent (its socket never opens); joins go through the
 * host with {@link joinViewer}, as the upgrade handler does.
 */
export function wireViewer(
  host: ServerMatchHost,
  playerId: string,
  { readyStateFollowsClose = false }: IWireViewerOptions = {},
): IWiredViewer {
  let clientSocket: IClientWebSocket | null = null;
  let open = true;
  const sent: IServerMessage[] = [];
  const serverSocket = {
    send(data: string) {
      sent.push(JSON.parse(data) as IServerMessage);
      clientSocket?.onmessage?.({ data });
    },
    close() {
      if (readyStateFollowsClose) open = false;
    },
    get readyState() {
      return open ? 1 : 3;
    },
  } as unknown as IMatchSocket;
  const mirrorLog = cell<readonly unknown[]>([]);
  const lifecycle = cell<IClientLifecycleState>({
    blockedBySequenceCollision: false,
    pendingIntentCount: 0,
    ready: false,
    reconnectScheduled: false,
    recoveringFromGap: false,
  });
  const disconnect = connectMultiplayerSession({
    auth: { playerId, token: 'wired-viewer-token' },
    clientRef: { current: null },
    setOffersReconnect: () => {},
    onOrder: () => {},
    lobbyStateRef: { current: null },
    matchId: host.matchId,
    options: {
      reconnect: false,
      socketFactory: () => {
        const socket: IClientWebSocket = {
          send() {},
          close() {},
          readyState: 1,
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
        };
        clientSocket = socket;
        return socket;
      },
    },
    url: 'ws://wired-viewer.test/socket',
    setClosedInfo: ignoreState,
    setWentBackTo: ignoreState,
    setClientLifecycle: lifecycle.set,
    setError: ignoreState,
    setEvents: cell<readonly unknown[]>([]).set,
    setIntentError: ignoreState,
    setLastSeq: cell(-1).set,
    setLobbyState: ignoreState,
    setMirrorLog: mirrorLog.set,
    setOwnPicks: ignoreState,
    setPausedInfo: ignoreState,
    setProjectionSignal: ignoreState,
    setStatus: ignoreState,
  });
  host.attachSocket(serverSocket, playerId);
  const mirror = () => buildMirrorSessionGated(mirrorLog.get());
  const session = (): IGameSession | null => {
    const gated = mirror();
    return gated.kind === 'session' ? gated.session : null;
  };
  const mirrored = (): readonly IGameEvent[] => {
    const gated = mirror();
    return gated.kind === 'session' ? gated.events : [];
  };
  return {
    serverSocket,
    sent,
    session,
    phase: () => session()?.currentState.phase ?? null,
    mirrorEventIds: () => mirrored().map((event) => event.id),
    mirrorEventTypes: () => mirrored().map((event) => event.type),
    lifecycle: lifecycle.get,
    close: () => {
      disconnect();
      host.detachSocket(serverSocket);
    },
  };
}

/** Runs the host's SessionJoin replay for a wired viewer. */
export async function joinViewer(
  host: ServerMatchHost,
  viewer: IWiredViewer,
  playerId: string,
  { lastSeq, requestedMatchId }: IViewerJoin = {},
): Promise<void> {
  await host.handleSessionJoin(
    viewer.serverSocket,
    playerId,
    lastSeq,
    requestedMatchId,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
}
