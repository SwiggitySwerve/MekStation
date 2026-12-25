/**
 * A loopback TCP relay in front of the app's server that a test can cut, so the
 * page and its service worker both lose the server, as they do when MekStation
 * is not running.
 */
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';

export async function startLoopbackRelay(target: string) {
  const { hostname, port } = new URL(target);
  const sockets = new Set<Socket>();
  let offline = false;
  let refused = 0;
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
  return {
    origin: `http://127.0.0.1:${address.port}`,
    setOffline,
    /** Connections turned away while offline: proof that something was lost. */
    refused: () => refused,
    close: async () => {
      setOffline(true);
      await new Promise<void>((resolve) => relay.close(() => resolve()));
    },
  };
}
