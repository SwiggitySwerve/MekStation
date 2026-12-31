/** @spec docs/miniature-weapon-mounts.md */
import { sha256 } from 'js-sha256';

import type { MiniatureLevel } from '../../miniatureAssets/format';
import type { IWeaponShape } from '../fittings';

import { encodeMiniature } from '../../miniatureAssets/encode';
import { createModelLoader } from '../../miniatureAssets/load';
import { MechPartGroup } from '../../tabletop/mechKitParts';
import { weaponSurfaces } from './weaponFiles.test-support';

const id = 'ppc-torso-collar';
const sourceHash = 'c'.repeat(64);
function staged(written: { id?: string; sourceHash?: string } = {}) {
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const digest = (level: MiniatureLevel) => {
    const bytes = new Uint8Array(
      encodeMiniature(weaponSurfaces(id), {
        id,
        sourceHash,
        level,
        credit: 'Test',
        ...written,
      }),
    );
    const hash = sha256(bytes);
    files.set(
      '/miniature-weapons/' + id + '.' + level + '.glb?v=' + hash.slice(0, 16),
      bytes,
    );
    return { sha256: hash, bytes: bytes.length, triangles: 1 };
  };
  const shape: IWeaponShape = {
    id,
    name: 'Collar',
    style: 'ppc.s2',
    sourceHash,
    contacts: [],
    box: [
      [0, 0, 0],
      [1, 1, 1],
    ],
    board: digest('board'),
    studio: digest('studio'),
  };
  const get = jest.fn(async (path: string) => ({
    ok: files.has(path),
    status: files.has(path) ? 200 : 404,
    arrayBuffer: async () => files.get(path)!.buffer,
  }));
  return { shape, files, get, loader: createModelLoader(get) };
}

it('loads each level of a weapon once from its own hashed address', async () => {
  const { shape, files, get, loader } = staged();
  const board = await loader.loadWeapon(shape, 'board');
  expect(board?.map((s) => s.group)).toEqual([MechPartGroup.Lower]);
  expect(await loader.loadWeapon(shape, 'board')).toBe(board);
  await loader.loadWeapon(shape, 'studio');
  expect(get.mock.calls.map(([path]) => path)).toEqual([...files.keys()]);
});

it('refuses a missing, changed or mislabelled file', async () => {
  const gone = staged();
  gone.files.clear();
  await expect(gone.loader.loadWeapon(gone.shape, 'board')).rejects.toThrow(
    'Unavailable weapon ' + id,
  );
  const changed = staged();
  for (const bytes of changed.files.values()) bytes[bytes.length - 1] ^= 1;
  await expect(
    changed.loader.loadWeapon(changed.shape, 'board'),
  ).rejects.toThrow('integrity mismatch');
  for (const written of [{ id: 'other' }, { sourceHash: 'd'.repeat(64) }]) {
    const other = staged(written);
    await expect(other.loader.loadWeapon(other.shape, 'board')).rejects.toThrow(
      'Mismatched miniature identity',
    );
  }
});

it('asks once for a file which is not there, and again when told to', async () => {
  const { shape, files, get, loader } = staged();
  const kept = new Map(files);
  files.clear();
  const load = () => loader.loadWeapon(shape, 'board');
  for (let i = 0; i < 3; i++)
    await expect(load()).rejects.toThrow('Unavailable weapon ' + id);
  expect(get).toHaveBeenCalledTimes(1);
  for (const [path, bytes] of kept) files.set(path, bytes);
  loader.forgetMissing();
  expect(await load()).toHaveLength(1);
});

it('asks again after a fault of the server', async () => {
  const { shape, get, loader } = staged();
  get.mockResolvedValueOnce({
    ok: false,
    status: 503,
    arrayBuffer: async () => new ArrayBuffer(0),
  });
  await expect(loader.loadWeapon(shape, 'board')).rejects.toThrow(id);
  expect(await loader.loadWeapon(shape, 'board')).toHaveLength(1);
});

it('gives nothing for a request which was given up', async () => {
  const { shape, get, loader } = staged();
  const gone = new AbortController();
  gone.abort();
  expect(await loader.loadWeapon(shape, 'board', gone.signal)).toBeUndefined();
  expect(get).not.toHaveBeenCalled();
});
