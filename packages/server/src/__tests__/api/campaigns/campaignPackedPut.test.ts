/**
 * PUT /api/campaigns/[id] with a gzip body, over a real HTTP server.
 *
 * The browser packs a save before it sends it. The route must store and answer
 * exactly what it does for the same save sent plain, and must refuse a body
 * that is damaged or too large without storing anything. Both servers are
 * covered: Next's resolver, which the app runs on, and the one without Next.
 */
import type { AddressInfo } from 'node:net';

// Next internal (checked against next 16.2.11), as in postMatchesBodyLimit.
import { apiResolver } from 'next/dist/server/api-utils/node/api-resolver';
import http from 'node:http';
import { gzipSync } from 'node:zlib';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { createApiRequestHandler } from '@/lib/server/apiRequestHandler';
import * as campaignRoute from '@/pages/api/campaigns/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const LIMIT = 16 * 1024 * 1024;

interface Answer {
  readonly status: number;
  readonly text: string;
}

type Listener = http.RequestListener;

const nextListener: Listener = (req, res) => {
  const id = decodeURIComponent((req.url ?? '').split('/').pop() ?? '');
  void apiResolver(
    req,
    res,
    { id },
    campaignRoute,
    {
      previewModeId: '',
      previewModeEncryptionKey: '',
      previewModeSigningKey: '',
      dev: false,
    },
    false,
    false,
    '/api/campaigns/[id]',
  );
};

const handleWithoutNext = createApiRequestHandler({
  routes: [['/api/campaigns/[id]', campaignRoute]],
  headers: [],
});
const apiServerListener: Listener = (req, res) => {
  void handleWithoutNext(req, res, {
    pathname: req.url ?? '/',
    search: '',
    query: {},
  });
};

/** One campaign for every save: each build of it has other force ids. */
const populated = buildPopulatedCampaign();

beforeAll(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterAll(() => resetSQLiteService());

describe.each([
  ['Next', nextListener],
  ['the server without Next', apiServerListener],
])('packed campaign save through %s', (name, listener) => {
  let server: http.Server;
  let port: number;
  let nextId = 0;

  beforeAll(async () => {
    server = http.createServer(listener);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((done) => void server.close(() => done())));

  function put(
    id: string,
    body: Buffer | string,
    headers: Record<string, string> = {},
    method = 'PUT',
  ): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: `/api/campaigns/${id}`,
          method,
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
            ...headers,
          },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (text += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
        },
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  const packed = (id: string, body: string | Buffer): Promise<Answer> =>
    put(id, gzipSync(body), { 'content-encoding': 'gzip' });

  /** A save of a new campaign; a fixed time, so two copies are comparable. */
  function save(campaignName = 'Über-Lanze 龍'): {
    id: string;
    body: { envelope: SerializedCampaign; baseVersion: number };
  } {
    nextId += 1;
    const id = `packed-${name.length}-${nextId}`;
    // A new campaign may not have one unit in two forces, as the fixture does.
    const forces = new Map(
      [...populated.forces.values()].map((force, index) => [
        force.id,
        { ...force, unitIds: [`unit-${index}`] },
      ]),
    );
    const campaign = { ...populated, id, name: campaignName, forces };
    const envelope = buildSerializedCampaign(campaign, 'device-a', 1);
    return {
      id,
      body: {
        envelope: { ...envelope, savedAt: '2026-01-01T00:00:00.000Z' },
        baseVersion: 0,
      },
    };
  }

  /** A stored record or an answer without what differs between two campaigns. */
  const comparable = (value: unknown, id: string): string =>
    JSON.stringify(value)
      .replaceAll(id, 'ID')
      .replace(/"(updatedAt|occurredAt)":"[^"]*"/g, '"$1":""');

  const nothingStored = (id: string): void =>
    expect(readCampaign(id).kind).toBe('not_found');

  it('stores the same record and gives the same answer as a plain save', async () => {
    const plain = save();
    const other = save();
    const plainAnswer = await put(plain.id, JSON.stringify(plain.body));
    const packedAnswer = await packed(other.id, JSON.stringify(other.body));

    expect(plainAnswer).toMatchObject({ status: 200 });
    expect(packedAnswer).toMatchObject({ status: 200 });
    expect(comparable(packedAnswer.text, other.id)).toBe(
      comparable(plainAnswer.text, plain.id),
    );
    expect(comparable(readCampaign(other.id), other.id)).toBe(
      comparable(readCampaign(plain.id), plain.id),
    );
  });

  it('refuses a stale save with the same conflict', async () => {
    const { id, body } = save();
    await put(id, JSON.stringify(body));
    const plainAnswer = await put(id, JSON.stringify(body));
    const packedAnswer = await packed(id, JSON.stringify(body));

    expect(plainAnswer.status).toBe(409);
    expect(packedAnswer).toEqual(plainAnswer);
    expect(readCampaign(id)).toMatchObject({ record: { version: 1 } });
  });

  it.each([
    ['no envelope', '{"baseVersion":0}', 400],
    ['another campaign in the body', JSON.stringify(save().body), 400],
    ['text that is not JSON', '{"envelope":', 400],
    ['an empty body', '', 400],
  ])('refuses %s with the same answer', async (_case, text, status) => {
    const { id } = save();
    const plainAnswer = await put(id, text);
    expect(plainAnswer.status).toBe(status);
    expect(await packed(id, text)).toEqual(plainAnswer);
    nothingStored(id);
  });

  it('measures the unpacked size against the limit of a plain body', async () => {
    const { id, body } = save();
    const text = JSON.stringify(body);
    const atLimit = text.padEnd(LIMIT - Buffer.byteLength(text) + text.length);
    expect(Buffer.byteLength(atLimit)).toBe(LIMIT);

    const over = `${atLimit} `;
    const plainAnswer = await put(id, over);
    expect(plainAnswer).toEqual({
      status: 413,
      text: 'Body exceeded 16mb limit',
    });
    expect(gzipSync(over).length).toBeLessThan(LIMIT / 100);
    expect(await packed(id, over)).toEqual(plainAnswer);
    nothingStored(id);

    expect((await packed(id, atLimit)).status).toBe(200);
  });

  it.each([
    ['cut short', (z: Buffer) => z.subarray(0, z.length - 20)],
    [
      'damaged',
      (z: Buffer) => {
        const bad = Buffer.from(z);
        bad.fill(0xff, z.length >> 1, (z.length >> 1) + 40);
        return bad;
      },
    ],
    ['empty', () => Buffer.alloc(0)],
  ])('refuses a packed body that is %s', async (_case, spoil) => {
    const { id, body } = save();
    const answer = await put(id, spoil(gzipSync(JSON.stringify(body))), {
      'content-encoding': 'gzip',
    });
    expect(answer).toEqual({ status: 400, text: 'Invalid body' });
    nothingStored(id);
  });

  it('refuses a body whose label is wrong, either way round', async () => {
    const { id, body } = save();
    const text = JSON.stringify(body);
    const plainAsPacked = await put(id, text, { 'content-encoding': 'gzip' });
    expect(plainAsPacked).toEqual({ status: 400, text: 'Invalid body' });
    const packedAsPlain = await put(id, gzipSync(text));
    expect(packedAsPlain).toEqual({ status: 400, text: 'Invalid JSON' });
    nothingStored(id);
  });

  // A guest at the home door may read this campaign, never save it.
  it.each(['GET', 'DELETE'])('unpacks nothing for a %s', async (method) => {
    const { id, body } = save();
    await put(id, JSON.stringify(body));
    const answer = await put(
      id,
      gzipSync('{}'),
      { 'content-encoding': 'gzip' },
      method,
    );
    expect(answer).toEqual({ status: 400, text: 'Invalid JSON' });
    expect(readCampaign(id)).toMatchObject({ record: { version: 1 } });
  });

  it('takes a body sent in chunks, without its length', async () => {
    const { id, body } = save();
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: `/api/campaigns/${id}`,
          method: 'PUT',
          headers: {
            'content-type': 'application/json',
            'content-encoding': 'gzip',
            'transfer-encoding': 'chunked',
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end(gzipSync(JSON.stringify(body)));
    });
    expect(status).toBe(200);
  });

  it('stores nothing when the connection is cut during the upload', async () => {
    const { id, body } = save();
    const zipped = gzipSync(JSON.stringify(body));
    await new Promise<void>((done) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: `/api/campaigns/${id}`,
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'content-length': zipped.length,
        },
      });
      req.on('error', () => done());
      req.write(zipped.subarray(0, zipped.length >> 1), () =>
        setTimeout(() => req.destroy(new Error('cut')), 50),
      );
    });
    nothingStored(id);
    // The same save sent again after the cut is taken once.
    expect((await put(id, zipped, { 'content-encoding': 'gzip' })).status).toBe(
      200,
    );
    expect(readCampaign(id)).toMatchObject({ record: { version: 1 } });
  });
});
