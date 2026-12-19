/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { writePack } from '../output';

const base = mkdtempSync(join(tmpdir(), 'miniature-output-'));
const out = join(base, 'pack');
const manifest = join(out, 'manifest.json');
const model = join(out, 'scout.board.glb');
const contents = 'old';
beforeAll(() => {
  mkdirSync(out);
  writeFileSync(manifest, contents);
  writeFileSync(model, contents);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

it('keeps the working pack intact if the last model fails during conversion', async () => {
  await expect(
    writePack(out, async (save) => {
      save('scout.board.glb', Buffer.from('fresh'));
      expect(readFileSync(model, 'utf8')).toBe(contents);
      throw new Error('Bad input');
    }),
  ).rejects.toThrow('Bad input');
  expect(readFileSync(manifest, 'utf8')).toBe(contents);
  expect(readFileSync(model, 'utf8')).toBe(contents);
  expect(readdirSync(base)).toEqual(['pack']);
});
it('does not swap in an incomplete set or erase other files in the destination', async () => {
  await expect(
    writePack(out, async (save) => {
      save('scout.board.glb', Buffer.from('fresh'));
    }),
  ).rejects.toThrow(/manifest/);
  writeFileSync(join(out, 'private.stl'), 'keep');
  await expect(
    writePack(out, async (save) => {
      save('scout.board.glb', Buffer.from('fresh'));
      save('manifest.json', Buffer.from('new'));
    }),
  ).rejects.toThrow(/private.stl/);
  expect(readFileSync(join(out, 'private.stl'), 'utf8')).toBe('keep');
  expect(readFileSync(model, 'utf8')).toBe(contents);
});
it('rejects a path outside the staged pack and conflicting writes', async () => {
  for (const name of [
    '../other.board.glb',
    '../manifest.json',
    'scout.stl',
    '/outside.studio.glb',
    'scout.board.pieces.txt',
    'scout.extra.pieces.bin',
  ]) {
    await expect(
      writePack(out, async (save) => save(name, Buffer.from('bad'))),
    ).rejects.toThrow(/name/i);
  }
  await expect(
    writePack(out, async (save) => {
      save('manifest.json', Buffer.from('one'));
      save('manifest.json', Buffer.from('two'));
    }),
  ).rejects.toThrow(/exist/i);
  expect(readFileSync(manifest, 'utf8')).toBe(contents);
  expect(readdirSync(base)).toEqual(['pack']);
});

it('publishes the manifest and its models only after creation succeeds', async () => {
  const target = join(base, 'new');
  for (const label of ['initial', 'replacement']) {
    const result = await writePack(target, async (save) => {
      save('scout.board.glb', Buffer.from(label));
      save('scout-bare.board.pieces.bin', Buffer.from(label));
      save('scout-bare.studio.pieces.bin', Buffer.from(label));
      save('manifest.json', Buffer.from(label));
      return label;
    });
    expect(result).toBe(label);
    for (const file of [
      'scout.board.glb',
      'scout-bare.board.pieces.bin',
      'scout-bare.studio.pieces.bin',
      'manifest.json',
    ]) {
      expect(readFileSync(join(target, file), 'utf8')).toBe(label);
    }
  }
  expect(readdirSync(base).sort()).toEqual(['new', 'pack']);
});
