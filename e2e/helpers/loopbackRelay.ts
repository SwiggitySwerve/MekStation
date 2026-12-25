/**
 * A loopback TCP relay in front of the app's server that a test can cut, so the
 * page and its service worker both lose the server, as they do when MekStation
 * is not running. It also lists the writes it passed on.
 */
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { connect, createServer, type Socket } from 'node:net';
import { duplexPair } from 'node:stream';

import { bodyText } from './sentBody';

/** A request other than GET or HEAD that left the browser with its whole body. */
export interface RelayedWrite {
  url: string;
  method: string;
  /** The body as text, unpacked if it was sent packed. */
  postData: string;
  /** performance.now() of this process when the body was complete. */
  atMs: number;
}

export async function startLoopbackRelay(target: string) {
  const { hostname, port } = new URL(target);
  const sockets = new Set<Socket>();
  let offline = false;
  let refused = 0;
  let origin = '';
  const writes: RelayedWrite[] = [];
  // Reads a copy of what each client sends. Its answers go nowhere, and it
  // never ends a quiet connection, whose next request it would then miss.
  const reader = createHttpServer(
    { keepAliveTimeout: 0, headersTimeout: 0, requestTimeout: 0 },
    (request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const method = request.method ?? '';
        if (method !== 'GET' && method !== 'HEAD')
          writes.push({
            url: `${origin}${request.url}`,
            method,
            postData: bodyText(
              Buffer.concat(chunks),
              request.headers['content-encoding'],
            ),
            atMs: performance.now(),
          });
        response.end();
      });
    },
  );
  reader.on('clientError', (_error, socket) => socket.destroy());
  const relay = createServer((client) => {
    if (offline) {
      refused += 1;
      client.destroy();
      return;
    }
    const upstream = connect(Number(port), hostname);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => {
        sockets.delete(socket);
        client.destroy();
        upstream.destroy();
      });
    }
    const [copy, read] = duplexPair();
    copy.on('error', () => copy.destroy());
    copy.resume();
    reader.emit('connection', read);
    client.on('data', (chunk) => {
      if (copy.writable) copy.write(chunk);
    });
    client.on('close', () => copy.destroy());
    client.pipe(upstream).pipe(client);
  });
  /** Cuts open connections and refuses new ones until set back to false. */
  const setOffline = (value: boolean) => {
    offline = value;
    if (value) for (const socket of sockets) socket.destroy();
  };
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const address = relay.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected a loopback port');
  origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    /** What the pages and their service worker wrote, in order of arrival. */
    writes,
    setOffline,
    /** Connections turned away while offline: proof that something was lost. */
    refused: () => refused,
    close: async () => {
      setOffline(true);
      await new Promise<void>((resolve) => relay.close(() => resolve()));
    },
  };
}
