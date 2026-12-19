/**
 * Loopback WebSocket harness for the combat reconnect suite. Not a test
 * file.
 *
 * A real `http` server on 127.0.0.1 (ephemeral port) upgrades with `ws`
 * as `server.js` does: the credential rides in the subprotocol header,
 * only the version marker is echoed, and the verified player id is
 * handed to the production `bindMultiplayerSocketConnection`. Clients are
 * the real `connect()` running over `ws.WebSocket`, so a dropped TCP
 * connection fires the client's own reconnect timer.
 *
 * The token check is a stand-in for the HTTP upgrade's signature check:
 * each seat has one fixed test token. Nothing leaves the loopback host.
 *
 * Faults are injected only at the server socket boundary the binder
 * sees. `setOutbound(connection, 'drop')` discards every frame the
 * server writes to that connection: the host still commits, the client
 * never hears. `setInbound(connection, 'drop' | 'hold')` discards or
 * parks the client's Intent frames before the binder reads them;
 * `releaseHeld` delivers parked frames in order. Every frame in either
 * direction is recorded raw (parsed JSON, not schema-parsed), so frames
 * and fields the protocol has not yet published are still visible.
 *
 * Waiting is event-driven: `until` re-checks its predicate after every
 * recorded frame, binder log line, client event and socket close. A real
 * timer captured before any test installs fake timers bounds the wait
 * and reports what was seen; it never paces the test.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import type { AddressInfo } from 'node:net';

import { createServer, type Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

import type { IIntentPayload } from '@/types/multiplayer/Protocol';

import {
  connect,
  type IClientWebSocket,
  type IMultiplayerClient,
} from '@/lib/multiplayer/client';
import {
  readCredentialProtocol,
  WS_PROTOCOL_VERSION,
} from '@/lib/multiplayer/socketCredentialProtocol';

import type { ServerMatchHost } from '../ServerMatchHost';

import {
  bindMultiplayerSocketConnection,
  type IWireMatchSocket,
} from '../bindMultiplayerSocketConnection';

/** Real timers, captured before any test fakes them. */
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const UNTIL_DEADLINE_MS = 10_000;
const LOOPBACK = '127.0.0.1';
const SOCKET_PATH = '/api/multiplayer/socket';

export type IRawFrame = Readonly<Record<string, unknown>>;
export type FramePolicy = 'deliver' | 'drop' | 'hold';

export interface IFrameRecord {
  readonly direction: 'to-server' | 'to-client';
  readonly connection: number;
  readonly playerId: string;
  readonly frame: IRawFrame;
  readonly fate: 'delivered' | 'dropped' | 'held';
}

export interface IServerConnection {
  readonly id: number;
  readonly playerId: string;
  readonly connectionKey: string;
  readonly logs: readonly string[];
  readonly closed: () => boolean;
}

export interface ICombatSocketServer {
  readonly url: string;
  readonly frames: readonly IFrameRecord[];
  readonly connections: readonly IServerConnection[];
  /** Binder warnings and errors, for the final cleanliness check. */
  readonly binderProblems: readonly string[];
  readonly connectionsOf: (playerId: string) => IServerConnection[];
  readonly setOutbound: (
    connection: number,
    policy: 'deliver' | 'drop',
  ) => void;
  readonly setInbound: (connection: number, policy: FramePolicy) => void;
  /** Deliver parked Intent frames to the binder, oldest first. */
  readonly releaseHeld: (connection: number) => void;
  /** Destroy the TCP connection without a close handshake. */
  readonly dropConnection: (connection: number) => void;
  readonly until: (label: string, predicate: () => boolean) => Promise<void>;
  readonly pulse: () => void;
  readonly close: () => Promise<void>;
}

export interface ICombatSocketClient {
  readonly playerId: string;
  readonly client: IMultiplayerClient;
  readonly applied: readonly string[];
  readonly replaced: readonly unknown[];
  readonly errors: readonly unknown[];
  readonly send: (intent: IIntentPayload) => void;
  readonly close: () => void;
}

function rawJson(data: unknown): IRawFrame {
  const text =
    typeof data === 'string'
      ? data
      : Buffer.isBuffer(data)
        ? data.toString('utf8')
        : Array.isArray(data)
          ? Buffer.concat(data as Buffer[]).toString('utf8')
          : String(data);
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object'
      ? (parsed as IRawFrame)
      : { unparsed: text };
  } catch {
    return { unparsed: text };
  }
}

export function startCombatSocketServer(options: {
  readonly host: ServerMatchHost;
  readonly matchId: string;
  /** One fixed credential per seat; anything else is refused. */
  readonly tokens: Readonly<Record<string, string>>;
}): Promise<ICombatSocketServer> {
  const frames: IFrameRecord[] = [];
  const connections: IServerConnection[] = [];
  const binderProblems: string[] = [];
  const rawSockets = new Map<number, WebSocket>();
  const outbound = new Map<number, 'deliver' | 'drop'>();
  const inbound = new Map<number, FramePolicy>();
  const held = new Map<number, Array<() => void>>();
  const watchers = new Set<() => void>();

  const pulse = (): void => {
    for (const check of Array.from(watchers)) check();
  };

  const describe = (): string =>
    frames
      .map(
        (record) =>
          `${record.direction} #${record.connection} ${record.playerId} ` +
          `${String(record.frame.kind)} ${record.fate}`,
      )
      .concat(
        connections.flatMap((connection) =>
          connection.logs.map((line) => `log #${connection.id} ${line}`),
        ),
      )
      .join('\n');

  const until = (label: string, predicate: () => boolean): Promise<void> => {
    if (predicate()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const check = (): void => {
        let met = false;
        try {
          met = predicate();
        } catch (error) {
          realClearTimeout(deadline);
          watchers.delete(check);
          reject(error);
          return;
        }
        if (!met) return;
        realClearTimeout(deadline);
        watchers.delete(check);
        resolve();
      };
      const deadline = realSetTimeout(() => {
        watchers.delete(check);
        reject(
          new Error(`Timed out waiting for ${label}. Seen:\n${describe()}`),
        );
      }, UNTIL_DEADLINE_MS);
      watchers.add(check);
    });
  };

  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    handleProtocols: (protocols) =>
      protocols.has(WS_PROTOCOL_VERSION) ? WS_PROTOCOL_VERSION : false,
  });

  const bind = (ws: WebSocket, playerId: string, matchId: string): void => {
    const id = connections.length + 1;
    const logs: string[] = [];
    let closed = false;
    const connectionKey = `combat-socket-${id}`;
    connections.push({
      id,
      playerId,
      connectionKey,
      logs,
      closed: () => closed,
    });
    rawSockets.set(id, ws);

    const controlled = {
      get readyState() {
        return ws.readyState;
      },
      get bufferedAmount() {
        return ws.bufferedAmount;
      },
      send(data: string) {
        const drop = outbound.get(id) === 'drop';
        frames.push({
          direction: 'to-client',
          connection: id,
          playerId,
          frame: rawJson(data),
          fate: drop ? 'dropped' : 'delivered',
        });
        if (!drop) ws.send(data);
        queueMicrotask(pulse);
      },
      close(code?: number, reason?: string) {
        ws.close(code, reason);
      },
      on(event: string, listener: (data?: unknown) => void) {
        if (event !== 'message') {
          ws.on(event, () => listener());
          return controlled;
        }
        ws.on('message', (data: unknown) => {
          const frame = rawJson(data);
          const policy =
            frame.kind === 'Intent'
              ? (inbound.get(id) ?? 'deliver')
              : 'deliver';
          frames.push({
            direction: 'to-server',
            connection: id,
            playerId,
            frame,
            fate:
              policy === 'drop'
                ? 'dropped'
                : policy === 'hold'
                  ? 'held'
                  : 'delivered',
          });
          if (policy === 'deliver') listener(data);
          if (policy === 'hold') {
            const parked = held.get(id) ?? [];
            parked.push(() => listener(data));
            held.set(id, parked);
          }
          queueMicrotask(pulse);
        });
        return controlled;
      },
    } as unknown as IWireMatchSocket;

    const record =
      (level: 'log' | 'warn' | 'error') =>
      (...args: unknown[]): void => {
        const line = args.map(String).join(' ');
        logs.push(line);
        if (level !== 'log') binderProblems.push(`#${id} ${level} ${line}`);
        queueMicrotask(pulse);
      };
    void bindMultiplayerSocketConnection({
      socket: controlled,
      matchId,
      verifiedPlayerId: playerId,
      connectionKey,
      registry: {
        getOrCreate: async (requested: string) =>
          requested === options.matchId ? options.host : null,
      },
      logger: {
        log: record('log'),
        warn: record('warn'),
        error: record('error'),
      },
    }).then(
      () => queueMicrotask(pulse),
      (error: unknown) => {
        binderProblems.push(`#${id} bind failed ${String(error)}`);
        queueMicrotask(pulse);
      },
    );
    // Registered after the binder's own close listener, so `closed`
    // means the binder has already detached and released the socket.
    ws.on('close', () => {
      closed = true;
      queueMicrotask(pulse);
    });
  };

  const server: Server = createServer((_req, res) => {
    res.statusCode = 404;
    res.end();
  });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${LOOPBACK}`);
    const matchId = url.searchParams.get('matchId');
    const playerId = url.searchParams.get('playerId');
    const token = readCredentialProtocol(req.headers['sec-websocket-protocol']);
    if (
      url.pathname !== SOCKET_PATH ||
      !matchId ||
      !playerId ||
      options.tokens[playerId] === undefined ||
      options.tokens[playerId] !== token
    ) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => bind(ws, playerId, matchId));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `ws://${LOOPBACK}:${port}${SOCKET_PATH}`,
        frames,
        connections,
        binderProblems,
        connectionsOf: (playerId) =>
          connections.filter((connection) => connection.playerId === playerId),
        setOutbound: (connection, policy) => outbound.set(connection, policy),
        setInbound: (connection, policy) => inbound.set(connection, policy),
        releaseHeld: (connection) => {
          const parked = held.get(connection) ?? [];
          held.delete(connection);
          for (const deliver of parked) deliver();
        },
        dropConnection: (connection) => {
          const ws = rawSockets.get(connection);
          if (!ws) throw new Error(`No connection #${connection}`);
          ws.terminate();
        },
        until,
        pulse,
        close: async () => {
          for (const ws of wss.clients) ws.terminate();
          await new Promise<void>((done) => wss.close(() => done()));
          await new Promise<void>((done) => server.close(() => done()));
          watchers.clear();
        },
      });
    });
  });
}

/** A real `connect()` client over `ws.WebSocket` to the loopback server. */
export function connectCombatClient(
  server: ICombatSocketServer,
  options: {
    readonly matchId: string;
    readonly playerId: string;
    readonly token: string;
  },
): ICombatSocketClient {
  const applied: string[] = [];
  const replaced: unknown[] = [];
  const errors: unknown[] = [];
  const after = (): void => queueMicrotask(server.pulse);
  const client = connect(
    server.url,
    options.matchId,
    { playerId: options.playerId, token: options.token },
    {
      socketFactory: (url, protocols) => {
        const ws = new WebSocket(url, protocols, { perMessageDeflate: false });
        // Registered before the client's own handlers: the microtask
        // runs after the client has processed the same frame.
        ws.addEventListener('open', after);
        ws.addEventListener('message', after);
        ws.addEventListener('close', after);
        return ws as unknown as IClientWebSocket;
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
    after();
  });
  client.on('streamReplaced', (payload) => {
    applied.length = 0;
    replaced.push(payload);
    after();
  });
  client.on('error', (payload) => {
    errors.push(payload);
    after();
  });
  client.on('ready', after);
  client.on('lifecycle', after);
  client.on('close', after);
  return {
    playerId: options.playerId,
    client,
    applied,
    replaced,
    errors,
    send: (intent) => client.send(intent),
    close: () => client.close(),
  };
}

/** Frames one connection carried, in order. */
export function framesOn(
  server: ICombatSocketServer,
  connection: number,
  direction: IFrameRecord['direction'],
): IRawFrame[] {
  return server.frames
    .filter(
      (record) =>
        record.connection === connection && record.direction === direction,
    )
    .map((record) => record.frame);
}

export function framesOfKind(
  frames: readonly IRawFrame[],
  kind: string,
): IRawFrame[] {
  return frames.filter((frame) => frame.kind === kind);
}

/** Wait until a seat's newest connection has joined and its client is ready. */
export async function untilJoined(
  server: ICombatSocketServer,
  seat: ICombatSocketClient,
  connectionCount: number,
): Promise<IServerConnection> {
  await server.until(`${seat.playerId} join #${connectionCount}`, () => {
    const connection = server.connectionsOf(seat.playerId)[connectionCount - 1];
    return (
      !!connection &&
      connection.logs.some((line) => line.includes('session joined')) &&
      seat.client.isReady()
    );
  });
  return server.connectionsOf(seat.playerId)[connectionCount - 1];
}

/** Count binder dispatch completions for Intent frames on a connection. */
export function dispatchedIntents(connection: IServerConnection): number {
  return connection.logs.filter((line) => line.includes('intent dispatched'))
    .length;
}
