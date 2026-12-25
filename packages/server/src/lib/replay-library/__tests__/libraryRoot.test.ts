/**
 * The packaged app points REPLAY_LIBRARY_ROOT at its user data folder, because
 * an update deletes the folder the server runs in. Every reader and writer of
 * the library must follow it.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import fs from 'node:fs';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import handler from '@/pages/api/replay-library/[source]/[gameId]';
import { makeTempFolder } from '@/test-utils/tempFolders';
import { GameSide, ReplaySource } from '@/types/gameplay';

import { scanReplayDirectory } from '../backfill-scan';
import { deleteReplay } from '../deleteReplay';
import { readReplayIndex } from '../index-reader';
import { appendManifestEntry } from '../index-writer';
import { persistQuickGame } from '../persistQuickGame';

const event = {
  id: 'evt-1',
  gameId: 'one',
  sequence: 0,
  timestamp: '2026-05-07T10:00:00.000Z',
  type: 'turn_started',
  turn: 1,
  phase: 'initiative',
  payload: {},
};

async function load(gameId: string): Promise<number> {
  let status = 0;
  const res = {
    status: (code: number) => {
      status = code;
      return res;
    },
    json: () => res,
    setHeader: () => res,
  };
  await handler(
    {
      method: 'GET',
      query: { source: 'quick', gameId },
      headers: {},
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return status;
}

describe('REPLAY_LIBRARY_ROOT', () => {
  const inherited = process.env.REPLAY_LIBRARY_ROOT;
  let workingFolder: string;
  let library: string;

  beforeEach(() => {
    workingFolder = makeTempFolder('replay-cwd-');
    library = makeTempFolder('replay-root-');
    jest.spyOn(process, 'cwd').mockReturnValue(workingFolder);
    process.env.REPLAY_LIBRARY_ROOT = library;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (inherited === undefined) delete process.env.REPLAY_LIBRARY_ROOT;
    else process.env.REPLAY_LIBRARY_ROOT = inherited;
  });

  it('is where replays are saved, listed, loaded and deleted', async () => {
    await appendManifestEntry({
      id: 'one',
      replaySource: ReplaySource.Quick,
      path: 'quick/one.jsonl',
      createdAt: '2026-05-07T12:00:00.000Z',
      turns: 1,
      winner: GameSide.Player,
      bvTotal: 1,
    } as Parameters<typeof appendManifestEntry>[0]);
    const recording = path.join(
      library,
      'simulation-reports',
      'quick',
      'one.jsonl',
    );
    fs.mkdirSync(path.dirname(recording), { recursive: true });
    fs.writeFileSync(recording, JSON.stringify(event));

    expect((await readReplayIndex()).map(({ id }) => id)).toEqual(['one']);
    expect(await load('one')).not.toBe(404);
    expect(await load('missing')).toBe(404);
    expect(await deleteReplay('one')).toBe(true);
    expect(fs.existsSync(recording)).toBe(false);
    expect(fs.readdirSync(workingFolder)).toEqual([]);
  });

  it('is where a finished game is saved', async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      NODE_ENV: 'production',
    });
    const created = { ...event, type: 'game_created', payload: { units: [] } };
    const { path: saved } = await persistQuickGame({
      gameId: 'one',
      events: [created as unknown as IGameEvent],
      winner: 'draw',
      aiVariant: 'aggressive-v2',
    });
    expect(saved).toBe(
      path.join(library, 'simulation-reports', 'quick', 'one.jsonl'),
    );
    expect((await readReplayIndex()).map(({ id }) => id)).toEqual(['one']);
    expect(fs.readdirSync(workingFolder)).toEqual([]);
  });

  it('is where recordings without an index are found', async () => {
    const quick = path.join(library, 'simulation-reports', 'quick');
    fs.mkdirSync(quick, { recursive: true });
    fs.writeFileSync(
      path.join(quick, 'one.jsonl'),
      JSON.stringify({
        ...event,
        type: 'game_created',
        payload: { units: [] },
      }),
    );
    expect((await scanReplayDirectory()).map(({ id }) => id)).toEqual(['one']);
    expect((await readReplayIndex()).map(({ id }) => id)).toEqual(['one']);
  });

  it('gives way to an explicit folder, and to the working folder when unset', async () => {
    const explicit = makeTempFolder('replay-explicit-');
    expect(await readReplayIndex({ cwd: explicit })).toEqual([]);
    delete process.env.REPLAY_LIBRARY_ROOT;
    const quick = path.join(workingFolder, 'simulation-reports', 'quick');
    fs.mkdirSync(quick, { recursive: true });
    fs.writeFileSync(path.join(quick, 'here.jsonl'), '');
    expect(await deleteReplay('here')).toBe(true);
  });
});
