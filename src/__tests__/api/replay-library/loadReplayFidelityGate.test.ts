/**
 * Row 2.1.7 (D-8 reader side): the replay-library load route serves a
 * stored game log, so it carries the same reader gate as
 * `GET /api/matches/[id]`. A log stamped above the requester's declared
 * reader maximum gets 409 with the reload reason and no events; absent or
 * invalid means 1.
 *
 * The GameCreated is the first line of the committed deep-swamp capture,
 * a real production event that the strict replay pipeline accepts.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { promises as fs, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import handler from '@/pages/api/replay-library/[source]/[gameId]';
import { REPLAY_FIDELITY_RELOAD_REASON } from '@/types/gameplay/ReplayFidelityVersion';
import { enableTestMode } from '@/utils/logger';

const REPO_ROOT = process.cwd();
const createdLine = readFileSync(
  path.join(
    REPO_ROOT,
    'src/lib/events/replay/__fixtures__/legacy-psr-unfixed/deep-swamp-continuation.ndjson',
  ),
  'utf8',
).split('\n')[0];

function createdEvent(stamp: Record<string, unknown>): Record<string, unknown> {
  const event = JSON.parse(createdLine) as Record<string, unknown>;
  return {
    ...event,
    payload: { ...stamp, ...(event.payload as Record<string, unknown>) },
  };
}

interface MockResponse extends NextApiResponse {
  status: jest.Mock;
  json: jest.Mock;
  setHeader: jest.Mock;
}

function response(): MockResponse {
  const res: Partial<MockResponse> = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    setHeader: jest.fn().mockReturnThis(),
  };
  return res as MockResponse;
}

describe('GET /api/replay-library/[source]/[gameId] replay-fidelity reader gate (row 2.1.7)', () => {
  let tmpDir: string;
  let cwdSpy: jest.SpyInstance | null = null;

  beforeAll(() => {
    enableTestMode();
  });

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'replay-fidelity-gate-'));
    cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(tmpDir);
  });

  afterEach(async () => {
    cwdSpy?.mockRestore();
    cwdSpy = null;
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  async function load(
    gameId: string,
    stamp: Record<string, unknown>,
    extraQuery: Record<string, unknown>,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const dir = path.join(tmpDir, 'simulation-reports', 'quick');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, `${gameId}.jsonl`),
      `${JSON.stringify(createdEvent(stamp))}\n`,
      'utf8',
    );
    const res = response();
    await handler(
      {
        method: 'GET',
        query: { source: 'quick', gameId, ...extraQuery },
        body: {},
        headers: {},
      } as unknown as NextApiRequest,
      res,
    );
    return {
      status: res.status.mock.calls[0]?.[0] as number,
      body: res.json.mock.calls[0]?.[0] as Record<string, unknown>,
    };
  }

  it('a stale page (no reader max) gets 409 with the reload reason and no events for a v2 log', async () => {
    const { status, body } = await load(
      'v2-stale',
      { replayFidelityVersion: 2 },
      {},
    );
    expect(status).toBe(409);
    expect(body).toEqual({ error: REPLAY_FIDELITY_RELOAD_REASON });
  });

  it('a reader max of 2 gets the v2 events', async () => {
    const { status, body } = await load(
      'v2-max2',
      { replayFidelityVersion: 2 },
      { replayFidelityReaderMax: '2' },
    );
    expect(status).toBe(200);
    expect(body.events).toEqual([createdEvent({ replayFidelityVersion: 2 })]);
  });

  it.each([
    ['no reader max', {}],
    ['reader max 2', { replayFidelityReaderMax: '2' }],
  ])(
    'an unstamped v1 log with %s is served unchanged',
    async (_label, extra) => {
      const { status, body } = await load('v1', {}, extra);
      expect(status).toBe(200);
      expect(body.events).toEqual([createdEvent({})]);
    },
  );

  it('an invalid reader max is treated as 1', async () => {
    const { status } = await load(
      'v2-invalid',
      { replayFidelityVersion: 2 },
      { replayFidelityReaderMax: 'latest' },
    );
    expect(status).toBe(409);
  });
});
