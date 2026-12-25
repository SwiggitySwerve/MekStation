/** Deleting a replay removes its files and entry, and nothing outside them. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { GameSide, ReplaySource } from '@/types/gameplay';

import { deleteReplay } from '../deleteReplay';
import { readReplayIndex } from '../index-reader';

let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), 'delete-replay-'));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

const reports = (...parts: string[]) =>
  path.join(cwd, 'simulation-reports', ...parts);

/** Writes a recording holding only an opening. */
async function record(relative: string): Promise<void> {
  await mkdir(path.dirname(reports(relative)), { recursive: true });
  await writeFile(
    reports(relative),
    JSON.stringify({ type: 'game_created', payload: {} }),
  );
}

const entry = (id: string): IReplayManifestEntry => ({
  id,
  replaySource: ReplaySource.Quick,
  path: `quick/${id}.jsonl`,
  createdAt: '2026-12-01T00:00:00.000Z',
  turns: 3,
  winner: GameSide.Player,
  bvTotal: 100,
  playerSide: GameSide.Player,
  aiVariant: 'basic',
});

const index = (entries: readonly IReplayManifestEntry[]) =>
  writeFile(reports('replay-index.json'), JSON.stringify(entries));

it('removes the recording and the entry, and keeps the others', async () => {
  await record('quick/one.jsonl');
  await record('quick/two.jsonl');
  await index([entry('one'), entry('two')]);

  await expect(deleteReplay('one', { cwd })).resolves.toBe(true);

  expect((await readReplayIndex({ cwd })).map(({ id }) => id)).toEqual(['two']);
  await expect(readFile(reports('quick/one.jsonl'))).rejects.toThrow();
  await expect(deleteReplay('one', { cwd })).resolves.toBe(false);
});

it('does not come back when the index is rebuilt from disk', async () => {
  await record('quick/one.jsonl');
  await record('games/run-1/old.jsonl');
  await record('quick/two.jsonl');

  await expect(deleteReplay('one', { cwd })).resolves.toBe(true);
  await expect(deleteReplay('old', { cwd })).resolves.toBe(true);

  expect((await readReplayIndex({ cwd })).map(({ id }) => id)).toEqual(['two']);
});

it('deletes only the source it is asked for', async () => {
  await record('quick/one.jsonl');
  await index([entry('one')]);

  await expect(
    deleteReplay('one', { cwd, source: ReplaySource.PvP }),
  ).resolves.toBe(false);

  expect(await readReplayIndex({ cwd })).toHaveLength(1);
});

it.each(['../outside', '..', 'quick/one', 'one.jsonl', 'a\\b', ''])(
  'refuses the id %j',
  async (id) => {
    await record('quick/one.jsonl');
    await writeFile(path.join(cwd, 'outside.jsonl'), 'keep');
    await writeFile(reports('outside.jsonl'), 'keep');

    await expect(deleteReplay(id, { cwd })).resolves.toBe(false);

    await expect(
      readFile(path.join(cwd, 'outside.jsonl'), 'utf8'),
    ).resolves.toBe('keep');
    await expect(readFile(reports('outside.jsonl'), 'utf8')).resolves.toBe(
      'keep',
    );
    await expect(readFile(reports('quick/one.jsonl'))).resolves.toBeDefined();
  },
);

it('reads and keeps an index written before matches named both sides', async () => {
  const old = {
    id: 'match-1',
    replaySource: ReplaySource.PvP,
    path: 'pvp/match-1.jsonl',
    createdAt: '2026-11-01T00:00:00.000Z',
    turns: 2,
    winner: null,
    bvTotal: null,
    opponentName: 'Bob',
    matchId: 'match-1',
  } satisfies IReplayManifestEntry;
  await mkdir(reports(), { recursive: true });
  await index([old, entry('one')]);

  await deleteReplay('one', { cwd });

  expect(await readReplayIndex({ cwd, repairStored: true })).toEqual([old]);
});
