import { nowIso } from '@/types/multiplayer/Protocol';

import type { IClientWebSocket } from '../client';

import { connect } from '../client';

interface IMockSocket extends IClientWebSocket {
  fireOpen(): void;
  fireClose(): void;
  inject(message: unknown): void;
}

export interface ISentMessage {
  kind: string;
  lastSeq?: number;
  deliveryCursor?: number;
  deliverySequence?: number;
}

function mockSocketFactory(): {
  factory: () => IClientWebSocket;
  last: () => IMockSocket;
  sentByClient: ISentMessage[];
} {
  const sockets: IMockSocket[] = [];
  const sentByClient: ISentMessage[] = [];
  const factory = (): IClientWebSocket => {
    const socket: IMockSocket = {
      send: (data: string) => {
        sentByClient.push(JSON.parse(data) as ISentMessage);
      },
      close: () => {},
      readyState: 1,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      fireOpen() {
        socket.onopen?.({});
      },
      fireClose() {
        socket.onclose?.({});
      },
      inject(message: unknown) {
        socket.onmessage?.({ data: JSON.stringify(message) });
      },
    };
    sockets.push(socket);
    return socket;
  };
  return { factory, last: () => sockets[sockets.length - 1], sentByClient };
}

/**
 * A client whose first `SessionJoin` is still unanswered. Unlike
 * `openReadyClient`, no empty replay is injected, so the replay a test
 * sends IS the from-zero answer to the connection's only join.
 */
export function openJoiningClient(options: { reconnect?: boolean } = {}) {
  const sockets = mockSocketFactory();
  const errors: { reason?: string }[] = [];
  const applied: unknown[] = [];
  const client = connect(
    'ws://localhost/x',
    'm1',
    { playerId: 'p1', token: 'tok' },
    {
      socketFactory: sockets.factory,
      reconnect: options.reconnect ?? false,
    },
  );
  client.on('error', (e) => errors.push(e as { reason?: string }));
  client.on('event', (e) => applied.push(e));
  sockets.last().fireOpen();
  return { sockets, errors, applied, sentByClient: sockets.sentByClient };
}

export function openReadyClient(options: { reconnect?: boolean } = {}) {
  const ready = openJoiningClient(options);
  const { sockets } = ready;
  // Both frames carry their required fields. Without them the schema
  // rejects the frame, the client never leaves its replay window, and
  // every assertion about "no gap" below would pass because nothing was
  // processed at all - which is exactly how this helper failed first.
  sockets.last().inject({
    kind: 'ReplayStart',
    matchId: 'm1',
    ts: nowIso(),
    fromSeq: 0,
    totalEvents: 0,
  });
  sockets.last().inject({
    kind: 'ReplayEnd',
    matchId: 'm1',
    ts: nowIso(),
    toSeq: 0,
  });
  return ready;
}
