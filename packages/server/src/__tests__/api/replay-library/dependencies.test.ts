/** @jest-environment node */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { mockReqRes } from '../nextApiMocks';

// Use eager imports as in the packaged server. Both routes read files only, so
// opening a recording has no reason to load saved games or force calculations.
jest.mock('@/services/forces/ForceRepository.helpers.server', () => {
  throw new Error('The replay library loaded force calculations');
});
jest.mock('@/services/persistence/SQLiteService', () => {
  throw new Error('The replay library loaded SQLite');
});

const inherited = process.env.REPLAY_LIBRARY_ROOT;
let library: string;

beforeEach(async () => {
  library = await mkdtemp(path.join(tmpdir(), 'replay-dependencies-'));
  process.env.REPLAY_LIBRARY_ROOT = library;
});

afterEach(async () => {
  if (inherited === undefined) delete process.env.REPLAY_LIBRARY_ROOT;
  else process.env.REPLAY_LIBRARY_ROOT = inherited;
  await rm(library, { recursive: true, force: true });
});

it('lists and opens a recording without the database and force modules', async () => {
  const event = {
    id: 'evt-0',
    gameId: 'one',
    sequence: 0,
    timestamp: '2026-05-07T10:00:00.000Z',
    type: 'turn_started',
    turn: 1,
    phase: 'initiative',
    payload: {},
  };
  const folder = path.join(library, 'simulation-reports', 'quick');
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'one.jsonl'), `${JSON.stringify(event)}\n`);
  const entry = {
    id: 'one',
    replaySource: 'quick',
    path: 'quick/one.jsonl',
    createdAt: event.timestamp,
    turns: 1,
    winner: 'player',
    bvTotal: null,
  };
  await writeFile(
    path.join(library, 'simulation-reports', 'replay-index.json'),
    JSON.stringify([entry]),
  );

  await jest.isolateModulesAsync(async () => {
    const { default: list } = await import('@/pages/api/replay-library');
    const { default: recording } =
      await import('@/pages/api/replay-library/[source]/[gameId]');

    const listed = mockReqRes();
    await list(listed.req, listed.res);
    expect(listed.result).toMatchObject({
      statusCode: 200,
      body: { entries: [entry], total: 1 },
    });

    const opened = mockReqRes({ query: { source: 'quick', gameId: 'one' } });
    await recording(opened.req, opened.res);
    expect(opened.result).toMatchObject({
      statusCode: 200,
      body: { events: [event], gameId: 'one' },
    });
  });
});
