/**
 * @jest-environment node
 */
/** DELETE /api/replay-library/<source>/<gameId> and its guards. */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import handler from '@/pages/api/replay-library/[source]/[gameId]';

const inherited = process.env.REPLAY_LIBRARY_ROOT;
let library: string;
let recording: string;

beforeEach(async () => {
  _resetRateLimitBucketsForTests();
  library = await mkdtemp(path.join(tmpdir(), 'delete-route-'));
  recording = path.join(library, 'simulation-reports', 'quick', 'one.jsonl');
  await mkdir(path.dirname(recording), { recursive: true });
  await writeFile(recording, '{}');
  // The route really deletes, so it must not see a library of this machine.
  process.env.REPLAY_LIBRARY_ROOT = library;
});

afterEach(async () => {
  if (inherited === undefined) delete process.env.REPLAY_LIBRARY_ROOT;
  else process.env.REPLAY_LIBRARY_ROOT = inherited;
  await rm(library, { recursive: true, force: true });
});

/** Sends one DELETE and returns the status. */
async function remove(
  source: string,
  gameId: string,
  host = '127.0.0.1:3600',
): Promise<number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'DELETE',
    headers: { host },
    query: { source, gameId },
  });
  await handler(req, res);
  return res.statusCode;
}

it('deletes the replay once', async () => {
  expect(await remove('quick', 'one')).toBe(200);
  await expect(readFile(recording)).rejects.toThrow();
  expect(await remove('quick', 'one')).toBe(404);
});

it('refuses another host, a path and an unknown source', async () => {
  expect(await remove('quick', 'one', 'evil.example')).toBe(403);
  expect(await remove('quick', '../one')).toBe(400);
  expect(await remove('..', 'one')).toBe(400);
  await expect(readFile(recording, 'utf8')).resolves.toBe('{}');
});

it('limits how fast replays can be deleted', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push(await remove('quick', 'none'));
  expect(statuses).toEqual([404, 404, 404, 404, 404, 429]);
});
