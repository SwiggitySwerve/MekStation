/** @jest-environment node */
import { once } from 'node:events';
import { Agent, createServer, request } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';

import type { ContextCampaignWrite } from '../../e2e/helpers/unloadDelivery';

import { startLoopbackRelay } from '../../e2e/helpers/loopbackRelay';
import { outsideWrites } from '../../e2e/helpers/unloadObservation';

async function withRelay(
  run: (
    relay: Awaited<ReturnType<typeof startLoopbackRelay>>,
    arrived: string[],
  ) => Promise<void>,
): Promise<void> {
  const arrived: string[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      arrived.push(`${req.method} ${req.url} ${body}`);
      res.end('ok');
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const relay = await startLoopbackRelay(`http://127.0.0.1:${port}`);
  try {
    await run(relay, arrived);
  } finally {
    await relay.close();
    server.close();
    server.closeAllConnections();
  }
}

test('lists each whole write on one kept connection, and no read', async () => {
  await withRelay(async (relay, arrived) => {
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    const send = async (method: string, path: string, parts: string[]) => {
      const req = request(`${relay.origin}${path}`, { method, agent });
      for (const part of parts) req.write(part);
      req.end();
      const [res] = await once(req, 'response');
      res.resume();
      await once(res, 'end');
    };
    await send('PUT', '/a', ['Kä', 'fer']);
    await send('GET', '/b', []);
    await send('PUT', '/a', ['x'.repeat(60_000)]);
    agent.destroy();
    expect(
      relay.writes.map(({ url, method, postData }) => [url, method, postData]),
    ).toEqual([
      [`${relay.origin}/a`, 'PUT', 'Käfer'],
      [`${relay.origin}/a`, 'PUT', 'x'.repeat(60_000)],
    ]);
    expect(arrived.map((line) => line.slice(0, 6))).toEqual([
      'PUT /a',
      'GET /b',
      'PUT /a',
    ]);
  });
});

test('lists a packed write as the text it holds, and passes it on packed', async () => {
  await withRelay(async (relay, arrived) => {
    const sent = await fetch(`${relay.origin}/a`, {
      method: 'PUT',
      headers: { 'Content-Encoding': 'gzip' },
      body: new Uint8Array(gzipSync('Käfer')),
    });
    expect(sent.status).toBe(200);
    expect(relay.writes.map(({ postData }) => postData)).toEqual(['Käfer']);
    expect(arrived[0]).not.toContain('fer');
  });
});

test('a write cut off before its end, or refused, is not listed', async () => {
  await withRelay(async (relay) => {
    const client = connect(Number(new URL(relay.origin).port), '127.0.0.1');
    client.on('error', () => undefined);
    client.write('PUT /a HTTP/1.1\r\nHost: x\r\nContent-Length: 9\r\n\r\nhalf');
    await new Promise((resolve) => setTimeout(resolve, 50));
    relay.setOffline(true);
    await once(client, 'close');
    await expect(
      fetch(`${relay.origin}/a`, { method: 'PUT', body: 'whole' }),
    ).rejects.toThrow();
    expect(relay.refused()).toBeGreaterThan(0);
    expect(relay.writes).toEqual([]);
  });
});

test('a service worker the browser reports stays an extra writer', () => {
  const reported = (serviceWorker: string | null): ContextCampaignWrite => ({
    url: 'http://x/a',
    method: 'PUT',
    postData: 'p',
    elapsedMs: 1,
    serviceWorker,
    resourceType: 'fetch',
    status: 200,
    failure: null,
    finishedMs: 2,
  });
  const relayed = { url: 'http://x/a', method: 'PUT', postData: 'p', atMs: 1 };
  expect(
    outsideWrites([relayed], [reported(null), reported('/sw.js')], 0).map(
      ({ serviceWorker, resourceType }) => [serviceWorker, resourceType],
    ),
  ).toEqual([
    [null, 'relay'],
    ['/sw.js', 'fetch'],
  ]);
});
