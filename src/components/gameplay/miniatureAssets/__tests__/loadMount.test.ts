/**
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { sha256 } from 'js-sha256';

import type { IMiniatureSurface, MiniatureLevel } from '../format';
import type { IMiniatureAsset, IMountBodyFiles } from '../pack';

import { encodeMiniature } from '../../../../../scripts/miniatures/encode';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { createModelLoader } from '../load';
import { mountPartPath } from '../pack';
import { encodePieceLibrary } from '../pieceLibrary';
import { merge, surfaceDigest } from '../surfaces';

function tri(group: G, material: M, offset: number): IMiniatureSurface {
  return {
    group,
    material,
    positions: new Float32Array([offset, 0, 0, offset + 1, 0, 0, offset, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
}

interface ITestBodyBundle {
  readonly bodyFiles: IMountBodyFiles;
  readonly files: ReadonlyMap<string, Uint8Array>;
  makeMount(
    id: string,
    stockId: string,
    pieces: readonly string[],
    overrideHash?: string,
  ): IMiniatureAsset;
}

function makeBodyBundle(
  bodyId: string,
  baseId: string,
  seed = 0,
): ITestBodyBundle {
  const lower = tri(G.Lower, M.Frame, seed);
  const upper = tri(G.Upper, M.Armor, seed + 2);
  const pieceA = tri(G.Upper, M.Weapon, seed + 4);
  const pieceB = tri(G.Upper, M.Trim, seed + 6);
  const bodyOrder = ['upper/armor', 'lower/frame'];
  const bareMerged = merge([upper, lower]);
  const bareHash = surfaceDigest(bareMerged);

  const files = new Map<string, Uint8Array>();
  const levels = {} as Record<
    MiniatureLevel,
    { sha256: string; bytes: number; surfaceHash: string }
  >;
  const pieceDigests = {} as Record<
    'boardPieces' | 'studioPieces',
    { sha256: string; bytes: number }
  >;

  for (const level of ['board', 'studio'] as const) {
    const glbBuf = encodeMiniature([lower, upper], {
      id: bodyId,
      sourceHash: bareHash,
      level,
      credit: 'Test Credit',
    });
    const glbBytes = new Uint8Array(
      glbBuf.buffer,
      glbBuf.byteOffset,
      glbBuf.byteLength,
    ).slice();
    const glbSha = sha256(glbBytes);
    levels[level] = {
      sha256: glbSha,
      bytes: glbBytes.byteLength,
      surfaceHash: bareHash,
    };
    files.set(
      mountPartPath(bodyId, level) + '?v=' + glbSha.slice(0, 16),
      glbBytes,
    );

    const libBytes = encodePieceLibrary({
      bodyId,
      level,
      bodyOrder,
      pieces: [
        { key: 'right-arm|ppc@1', surfaces: [pieceA] },
        { key: 'right-arm|ll@1', surfaces: [pieceB] },
      ],
    });
    const libSha = sha256(libBytes);
    const kind = level === 'board' ? 'boardPieces' : 'studioPieces';
    pieceDigests[kind] = { sha256: libSha, bytes: libBytes.byteLength };
    files.set(
      mountPartPath(bodyId, kind) + '?v=' + libSha.slice(0, 16),
      libBytes,
    );
  }

  const bodyFiles: IMountBodyFiles = {
    id: bodyId,
    baseId,
    board: levels.board,
    studio: levels.studio,
    boardPieces: pieceDigests.boardPieces,
    studioPieces: pieceDigests.studioPieces,
  };

  const pieceMap = new Map<string, IMiniatureSurface>([
    ['right-arm|ppc@1', pieceA],
    ['right-arm|ll@1', pieceB],
  ]);

  return {
    bodyFiles,
    files,
    makeMount(id, stockId, pieces, overrideHash) {
      const assembled = merge([
        upper,
        lower,
        ...pieces.map((k) => pieceMap.get(k)!),
      ]);
      const hash = overrideHash ?? surfaceDigest(assembled);
      const fakeSha = sha256(id + ':' + hash);
      return {
        id,
        name: id,
        source: baseId,
        original: baseId + '.stl',
        sourceHash: 'a'.repeat(64),
        mountTrial: {
          stockId,
          baseId,
          rosterHash: 'r'.repeat(64),
          surfaceHashes: { board: hash, studio: hash },
          parts: { body: bodyId, pieces },
        },
        board: { sha256: fakeSha, bytes: 100, triangles: 3 },
        studio: { sha256: fakeSha, bytes: 200, triangles: 3 },
        thumbnail: { sha256: 't'.repeat(64), bytes: 50 },
      };
    },
  };
}

describe('createModelLoader assembled weapon mounts', () => {
  it('fetches shared body GLB and piece library once across two concurrent designs on the same body', async () => {
    const bundle = makeBodyBundle('panther-bare', 'panther-alley-cat-1');
    const mountA = bundle.makeMount('trial-panther-9r', 'panther-pnt-9r', [
      'right-arm|ppc@1',
    ]);
    const mountB = bundle.makeMount('trial-panther-8z', 'panther-pnt-8z', [
      'right-arm|ll@1',
    ]);

    const get = jest.fn(async (url: string) => {
      const bytes = bundle.files.get(url);
      if (!bytes)
        return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
      return { ok: true, arrayBuffer: async () => bytes.slice().buffer };
    });
    const load = createModelLoader(get, (id) =>
      id === bundle.bodyFiles.id ? bundle.bodyFiles : undefined,
    );

    const [partsA, partsB] = await Promise.all([
      load(mountA, 'board'),
      load(mountB, 'board'),
    ]);

    expect(partsA).toBeDefined();
    expect(partsB).toBeDefined();
    expect(partsA!.every((p) => p.assetId === 'trial-panther-9r')).toBe(true);
    expect(partsB!.every((p) => p.assetId === 'trial-panther-8z')).toBe(true);
    // Exactly 2 requests total: 1 body GLB + 1 piece library!
    expect(get).toHaveBeenCalledTimes(2);
    const urls = get.mock.calls.map(([u]) => u).sort();
    expect(urls).toEqual([
      mountPartPath('panther-bare', 'board') +
        '?v=' +
        bundle.bodyFiles.board.sha256.slice(0, 16),
      mountPartPath('panther-bare', 'boardPieces') +
        '?v=' +
        bundle.bodyFiles.boardPieces.sha256.slice(0, 16),
    ]);
  });

  it('bounds per-base body/library cache at 4 for board and 2 for studio', async () => {
    const bundles = [0, 1, 2, 3, 4].map((i) =>
      makeBodyBundle(`body-${i}-bare`, `base-${i}`, i * 10),
    );
    const bodyMap = new Map(bundles.map((b) => [b.bodyFiles.id, b.bodyFiles]));
    const fileMap = new Map<string, Uint8Array>();
    for (const b of bundles) {
      for (const [k, v] of b.files) fileMap.set(k, v);
    }
    const get = jest.fn(async (url: string) => {
      const bytes = fileMap.get(url)!;
      return { ok: true, arrayBuffer: async () => bytes.slice().buffer };
    });
    const load = createModelLoader(get, (id) => bodyMap.get(id));

    // Load 5 distinct bodies at board level (cache bound = 4 -> evicts body-0)
    for (let i = 0; i < 5; i++) {
      const m = bundles[i].makeMount(`mount-b-${i}`, `stock-${i}`, [
        'right-arm|ppc@1',
      ]);
      await load(m, 'board');
    }
    expect(get).toHaveBeenCalledTimes(10); // 5 bodies * 2 files

    // Second design on body-4 hits the base cache (0 new fetches)
    const m4b = bundles[4].makeMount('mount-b-4-alt', 'stock-4-alt', [
      'right-arm|ll@1',
    ]);
    await load(m4b, 'board');
    expect(get).toHaveBeenCalledTimes(10);

    // Second design on evicted body-0 must re-fetch body + library (+2 fetches)
    const m0b = bundles[0].makeMount('mount-b-0-alt', 'stock-0-alt', [
      'right-arm|ll@1',
    ]);
    await load(m0b, 'board');
    expect(get).toHaveBeenCalledTimes(12);

    // Studio cache bound = 2: load 3 bodies -> body-0 evicted
    get.mockClear();
    for (let i = 0; i < 3; i++) {
      const m = bundles[i].makeMount(`mount-s-${i}`, `stock-s-${i}`, [
        'right-arm|ppc@1',
      ]);
      await load(m, 'studio');
    }
    expect(get).toHaveBeenCalledTimes(6);
    const ms2b = bundles[2].makeMount('mount-s-2-alt', 'stock-s-2-alt', [
      'right-arm|ll@1',
    ]);
    await load(ms2b, 'studio');
    expect(get).toHaveBeenCalledTimes(6);
    const ms0b = bundles[0].makeMount('mount-s-0-alt', 'stock-s-0-alt', [
      'right-arm|ll@1',
    ]);
    await load(ms0b, 'studio');
    expect(get).toHaveBeenCalledTimes(8);
  });

  it('throws cleanly on digest mismatch, corrupt body/library bytes, or missing body, and handles concurrent abort', async () => {
    const bundle = makeBodyBundle('wasp-bare', 'wasp-wsp-1l');
    const badDigestMount = bundle.makeMount(
      'trial-wasp-bad',
      'wasp-wsp-3s',
      ['right-arm|ppc@1'],
      '0'.repeat(64),
    );
    const goodMount = bundle.makeMount('trial-wasp-good', 'wasp-wsp-1a', [
      'right-arm|ppc@1',
    ]);

    const get = jest.fn(async (url: string) => {
      const bytes = bundle.files.get(url)!;
      return { ok: true, arrayBuffer: async () => bytes.slice().buffer };
    });
    const load = createModelLoader(get, (id) =>
      id === bundle.bodyFiles.id ? bundle.bodyFiles : undefined,
    );

    // Digest failure throws MountAssemblyError
    await expect(load(badDigestMount, 'board')).rejects.toThrow(/digest/i);

    // Missing body entry throws
    const loadNoBody = createModelLoader(get, () => undefined);
    await expect(loadNoBody(goodMount, 'board')).rejects.toThrow(/body/i);

    // Corrupt library bytes fail integrity check
    const corruptGet = jest.fn(async (url: string) => {
      const bytes = bundle.files.get(url)!.slice();
      if (url.includes('.pieces.bin')) bytes[bytes.length - 1] ^= 0xff;
      return { ok: true, arrayBuffer: async () => bytes.buffer };
    });
    const loadCorrupt = createModelLoader(corruptGet, () => bundle.bodyFiles);
    await expect(loadCorrupt(goodMount, 'board')).rejects.toThrow(/integrity/i);

    // Concurrent abort: cancelling mount A does not break mount B on the same body
    const resolvers: (() => void)[] = [];
    const deferredGet = jest.fn(
      (url: string, { signal }: { signal: AbortSignal }) =>
        new Promise<{ ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }>(
          (resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason));
            resolvers.push(() => {
              const bytes = bundle.files.get(url)!;
              resolve({
                ok: true,
                arrayBuffer: async () => bytes.slice().buffer,
              });
            });
          },
        ),
    );
    const loadDeferred = createModelLoader(deferredGet, () => bundle.bodyFiles);
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();
    const mountB = bundle.makeMount('trial-wasp-b', 'wasp-wsp-1k', [
      'right-arm|ll@1',
    ]);
    const pA = loadDeferred(goodMount, 'board', ctrlA.signal);
    const pB = loadDeferred(mountB, 'board', ctrlB.signal);
    ctrlA.abort();
    await expect(pA).resolves.toBeUndefined();
    for (const r of resolvers) r();
    const partsB = await pB;
    expect(partsB).toBeDefined();
    expect(partsB!.every((p) => p.assetId === 'trial-wasp-b')).toBe(true);
  });
});
