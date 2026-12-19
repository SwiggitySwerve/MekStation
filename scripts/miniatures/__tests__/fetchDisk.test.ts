/** @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md */
// Checking files already on disk: streamed hashing, a bounded number at once,
// and only "does not exist" counts as absent.
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  checkPresent,
  fileIsRight,
  isTemporaryName,
  nodeDiskIo,
  temporaryName,
  type IDiskIo,
} from '../fetch/disk';
import { sha } from './fetchFixture.test-support';

const folder = () => mkdtempSync(join(tmpdir(), 'minis-disk-'));

const ioError = (code: string): NodeJS.ErrnoException =>
  Object.assign(new Error(`${code}: simulated`), { code });

it('is right only with the exact size and hash, absent when missing', async () => {
  const dir = folder();
  const data = Buffer.from('a model file');
  const file = join(dir, 'a.board.glb');
  writeFileSync(file, data);
  const digest = { sha256: sha(data), bytes: data.length };
  await expect(fileIsRight(file, digest)).resolves.toBe(true);
  await expect(fileIsRight(file, { ...digest, bytes: 3 })).resolves.toBe(false);
  await expect(
    fileIsRight(file, { ...digest, sha256: 'a'.repeat(64) }),
  ).resolves.toBe(false);
  await expect(fileIsRight(join(dir, 'missing.glb'), digest)).resolves.toBe(
    false,
  );
});

it('stops on a folder where a file should be', async () => {
  const dir = folder();
  const path = join(dir, 'a.studio.glb');
  mkdirSync(path);
  const digest = { sha256: sha(Buffer.alloc(0)), bytes: statSync(path).size };
  await expect(fileIsRight(path, digest)).rejects.toThrow(
    /a\.studio\.glb.*not a regular file/,
  );
});

it.each(['EMFILE', 'EACCES', 'EIO'])(
  'stops with the file named on %s instead of downloading again',
  async (code) => {
    const failing: IDiskIo = {
      ...nodeDiskIo,
      stat: async () => {
        throw ioError(code);
      },
    };
    await expect(
      fileIsRight(
        '/x/miniatures/a.webp',
        { sha256: 'a'.repeat(64), bytes: 1 },
        failing,
      ),
    ).rejects.toThrow(new RegExp(`miniatures/a\\.webp.*${code}`));
    const hashing: IDiskIo = {
      stat: async () => ({ size: 1, isFile: () => true }),
      hash: async () => {
        throw ioError(code);
      },
    };
    await expect(
      fileIsRight(
        '/x/miniatures/b.webp',
        { sha256: 'a'.repeat(64), bytes: 1 },
        hashing,
      ),
    ).rejects.toThrow(new RegExp(`miniatures/b\\.webp.*${code}`));
  },
);

it('checks a bounded number of files at once', async () => {
  let open = 0;
  let peak = 0;
  const io: IDiskIo = {
    stat: async () => ({ size: 1, isFile: () => true }),
    hash: async () => {
      open += 1;
      peak = Math.max(peak, open);
      await new Promise((done) => setTimeout(done, 2));
      open -= 1;
      return 'b'.repeat(64);
    },
  };
  const items = Array.from({ length: 40 }, (_, i) => ({
    path: `/x/${i}.webp`,
    digest: { sha256: 'b'.repeat(64), bytes: 1 },
  }));
  const flags = await checkPresent(items, 5, io);
  expect(flags).toEqual(Array(40).fill(true));
  expect(peak).toBe(5);
});

it('hashes by stream to the same digest as a whole read', async () => {
  const dir = folder();
  const data = Buffer.alloc(3 * 1024 * 1024 + 17, 7);
  const file = join(dir, 'big.studio.glb');
  writeFileSync(file, data);
  await expect(nodeDiskIo.hash(file)).resolves.toBe(sha(data));
});

it('owns the temporary file name the cleanup looks for', () => {
  const name = temporaryName('/d/miniatures/alpha-a1.board.glb', 12);
  expect(name.endsWith('.part')).toBe(true);
  const base = name.split(/[\\/]/).pop()!;
  expect(isTemporaryName(base)).toBe(true);
  for (const other of [
    'alpha-a1.board.glb',
    'manifest.json',
    '.part',
    'x.part',
    '.a.part',
  ])
    expect(isTemporaryName(other)).toBe(false);
});
