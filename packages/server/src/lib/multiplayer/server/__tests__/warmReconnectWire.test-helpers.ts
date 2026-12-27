/**
 * In-process wire between one real `connect()` client and a live
 * `ServerMatchHost`, for the warm-reconnect suite. Not a test file.
 *
 * Every frame crosses the wire as JSON and is parsed with the protocol
 * schemas in both directions. The client keeps its applied history and
 * pending orders across `drop` and `resume`, as a browser tab does when
 * its socket fails. `resume` fires the client's own reconnect timer, so
 * the test must run on Jest fake timers. `withLostReplies` discards
 * every server frame sent while it runs: the command still commits, but
 * the client never hears about it.
 */

import {
  connect,
  type IClientWebSocket,
  type IMultiplayerClient,
} from '@/lib/multiplayer/client';
import {
  ClientMessageSchema,
  RECONNECT_MAX_MS,
  ServerMessageSchema,
  type IClientMessage,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import type { ServerMatchHost } from '../ServerMatchHost';
import type { IMatchSocket } from '../ServerMatchSocketTypes';

const SOCKET_OPEN = 1;
const SOCKET_CLOSED = 3;

export interface IWireSocket {
  readonly serverSocket: IMatchSocket;
  readonly connectionKey: string;
  /** Frames the client wrote on this socket. */
  readonly writes: IClientMessage[];
  /** Frames the server wrote on this socket, delivered or lost. */
  readonly reads: IServerMessage[];
}

export type ISentIntent = IIntent & { readonly intentId: string };

export interface IWarmReconnectWire {
  readonly client: IMultiplayerClient;
  readonly sockets: readonly IWireSocket[];
  /** Event types the client has applied on its current stream. */
  readonly applied: readonly string[];
  readonly latest: () => IWireSocket;
  /** Stamped intents the client has written, across every socket. */
  readonly sentIntents: () => ISentIntent[];
  readonly join: () => Promise<void>;
  readonly drop: () => void;
  readonly resume: () => Promise<void>;
  readonly withLostReplies: <T>(run: () => Promise<T>) => Promise<T>;
  readonly close: () => void;
}

export function isSentIntent(frame: IClientMessage): frame is ISentIntent {
  return frame.kind === 'Intent' && !!frame.intentId;
}

export function createWarmReconnectWire(
  host: ServerMatchHost,
  options: {
    readonly matchId: string;
    readonly playerId: string;
    readonly token: string;
  },
): IWarmReconnectWire {
  const sockets: IWireSocket[] = [];
  const clientSockets: IClientWebSocket[] = [];
  const applied: string[] = [];
  let repliesLost = false;

  const client = connect(
    'ws://warm-reconnect.invalid',
    options.matchId,
    { playerId: options.playerId, token: options.token },
    {
      socketFactory: () => {
        const writes: IClientMessage[] = [];
        const reads: IServerMessage[] = [];
        const clientSocket: IClientWebSocket = {
          readyState: SOCKET_OPEN,
          onopen: null,
          onclose: null,
          onerror: null,
          onmessage: null,
          send(data) {
            writes.push(ClientMessageSchema.parse(JSON.parse(data)));
          },
          close() {
            clientSocket.readyState = SOCKET_CLOSED;
            clientSocket.onclose?.({});
          },
        };
        const serverSocket: IMatchSocket = {
          get readyState() {
            return clientSocket.readyState;
          },
          send(data: string) {
            reads.push(ServerMessageSchema.parse(JSON.parse(data)));
            if (!repliesLost) clientSocket.onmessage?.({ data });
          },
          close() {
            clientSocket.close();
          },
        };
        clientSockets.push(clientSocket);
        sockets.push({
          serverSocket,
          connectionKey: `conn-${options.playerId}-${sockets.length + 1}`,
          writes,
          reads,
        });
        return clientSocket;
      },
    },
  );
  client.on('event', (event) => {
    if (
      event &&
      typeof event === 'object' &&
      'type' in event &&
      typeof event.type === 'string'
    )
      applied.push(event.type);
  });
  client.on('streamReplaced', () => {
    applied.length = 0;
  });

  const latest = (): IWireSocket => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error('The client has not opened a socket');
    return socket;
  };

  /** Open the newest socket and run the host's admission and join. */
  const join = async (): Promise<void> => {
    const socket = latest();
    clientSockets[sockets.length - 1].onopen?.({});
    const request = socket.writes.find((frame) => frame.kind === 'SessionJoin');
    if (!request) throw new Error('The client sent no SessionJoin');
    const principal = await host.admitSocket(
      socket.serverSocket,
      options.playerId,
      socket.connectionKey,
      true,
    );
    expect(principal).not.toBeNull();
    await host.handleSessionJoin(
      socket.serverSocket,
      options.playerId,
      request.lastSeq,
      request.matchId,
      request.deliveryCursor,
      request.replayFidelityReaderMaxVersion,
      request.streamGeneration,
    );
    expect(client.isReady()).toBe(true);
    for (const frame of socket.writes)
      if (frame.kind === 'OrderInquiry')
        await host.handleOrderInquiry(
          socket.connectionKey,
          options.playerId,
          frame.intentId,
        );
    const ack = socket.writes
      .filter((frame) => frame.kind === 'DeliveryAck')
      .at(-1);
    if (ack)
      await host.handleDeliveryAck(
        options.playerId,
        ack.deliverySequence,
        ack.streamGeneration,
      );
  };

  const drop = (): void => {
    host.detachSocket(latest().serverSocket);
    clientSockets[sockets.length - 1].close();
    expect(client.lifecycle().reconnectScheduled).toBe(true);
  };

  const resume = async (): Promise<void> => {
    const previous = sockets.length;
    // The longest wait: a second drop right after the first waits longer.
    jest.advanceTimersByTime(RECONNECT_MAX_MS);
    expect(sockets).toHaveLength(previous + 1);
    await join();
  };

  return {
    client,
    sockets,
    applied,
    latest,
    sentIntents: () =>
      sockets.flatMap((socket) => socket.writes).filter(isSentIntent),
    join,
    drop,
    resume,
    withLostReplies: async (run) => {
      repliesLost = true;
      try {
        return await run();
      } finally {
        repliesLost = false;
      }
    },
    close: () => {
      client.close();
      for (const socket of sockets) host.detachSocket(socket.serverSocket);
    },
  };
}
