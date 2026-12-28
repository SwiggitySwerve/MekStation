/**
 * A partial build adds to a folder which the game already reads, so a failed
 * conversion or check must leave that folder as it was. After a disk error
 * while the finished files are moved in, the same command has to be run again;
 * that is not tested here. The conversion is stubbed: the source files are not
 * in git.
 */
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IMiniaturePack } from '@/components/gameplay/miniatureAssets/pack';

import { buildInto } from '../build';
import { prepareSculpture } from '../convert';
import { findSourceFiles } from '../sourceFiles';

jest.mock('../sourceFiles', () => ({ findSourceFiles: jest.fn() }));
jest.mock('../convert', () => ({
  TRIANGLE_TARGETS: { board: 1, studio: 2 },
  readStl: () => ({ positions: [], indices: [] }),
  prepareSculpture: jest.fn(),
}));
jest.mock('../encode', () => ({
  encodeMiniature: (_: unknown, of: { id: string; level: string }) =>
    Buffer.from('new ' + of.id + ' ' + of.level),
}));
jest.mock('../preview', () => ({
  thumbnail: async () => Buffer.from('new preview'),
}));
jest.mock('@/components/gameplay/miniatureAssets/decode', () => ({
  decodeMiniature: () => [],
}));
// A stand-in source file holds the hash which its recipe asks for.
jest.mock('../digest', () => {
  const real = jest.requireActual('../digest');
  return {
    ...real,
    hash: (data: Buffer) =>
      data.subarray(0, 4).toString() === 'sha:'
        ? data.subarray(4).toString()
        : real.hash(data),
  };
});

const base = mkdtempSync(join(tmpdir(), 'miniature-partial-'));
const out = join(base, 'miniatures');
const committed = readFileSync('public/miniatures/manifest.json', 'utf8');
const models = new Set(['awesome-original', 'banshee-original']);
const partial = () => ({
  models,
  installed: JSON.parse(committed) as IMiniaturePack,
});
const hashes = () =>
  Object.fromEntries(
    readdirSync(out).map((name) => [
      name,
      createHash('sha256')
        .update(readFileSync(join(out, name)))
        .digest('hex'),
    ]),
  );

beforeAll(() => {
  jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  jest.mocked(findSourceFiles).mockImplementation(
    (_, wanted) =>
      new Map(
        wanted.map(({ sha256 }) => {
          const file = join(base, sha256);
          writeFileSync(file, 'sha:' + sha256);
          return [sha256, file];
        }),
      ),
  );
});
beforeEach(() => {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  for (const id of models)
    for (const file of ['.board.glb', '.studio.glb', '.webp'])
      writeFileSync(join(out, id + file), 'installed');
  writeFileSync(join(out, 'manifest.json'), committed);
  writeFileSync(join(out, 'unrelated.board.glb'), 'installed');
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const leftovers = () =>
  readdirSync(base).filter((name) => name.startsWith('.'));

it('leaves the folder as it was when a later conversion fails', async () => {
  const before = hashes();
  // The first model converts at both levels; the second one fails.
  jest
    .mocked(prepareSculpture)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockRejectedValue(Error('Bad sculpture'));
  await expect(buildInto(out, ['prints'], partial())).rejects.toThrow(
    'Bad sculpture',
  );
  expect(prepareSculpture).toHaveBeenCalledTimes(3);
  expect(hashes()).toEqual(before);
  expect(leftovers()).toEqual([]);
});

it('adds the converted files and the manifest once all have converted', async () => {
  jest.mocked(prepareSculpture).mockReset().mockResolvedValue([]);
  await buildInto(out, ['prints'], partial());
  expect(readFileSync(join(out, 'awesome-original.board.glb'), 'utf8')).toBe(
    'new awesome-original board',
  );
  expect(readFileSync(join(out, 'banshee-original.webp'), 'utf8')).toBe(
    'new preview',
  );
  expect(readFileSync(join(out, 'unrelated.board.glb'), 'utf8')).toBe(
    'installed',
  );
  expect(readFileSync(join(out, 'manifest.json'), 'utf8')).not.toBe(committed);
  expect(leftovers()).toEqual([]);
});
