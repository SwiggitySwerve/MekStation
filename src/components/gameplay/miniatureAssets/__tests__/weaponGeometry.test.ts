/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { sha256 } from 'js-sha256';

import type { IFrame } from '../../miniatureHierarchy/frames';
import type { IMiniatureSurface } from '../format';
import type { IMiniatureAsset, IMountBodyFiles } from '../pack';

import { encodeMiniature } from '../../../../../scripts/miniatures/encode';
import * as scriptGeometry from '../../../../../scripts/miniatures/mounts/geometry';
import * as scriptWeapons from '../../../../../scripts/miniatures/mounts/weapons';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { createModelLoader } from '../load';
import { assetUrl, mountPartPath } from '../pack';
import { encodePieceLibrary } from '../pieceLibrary';
import { merge, surfaceDigest } from '../surfaces';
import {
  LEVELS,
  MountLevel,
  SCULPT_DETAIL,
  sculpt,
  surfaces,
  transform,
  transformByFrame,
} from '../weaponGeometry';
import {
  isModuleStyle,
  MODULE_REVISION,
  MODULE_STYLES,
  sculptModule,
} from '../weapons';

describe('weaponGeometry single-owner exports and transformByFrame', () => {
  it('re-exports identical functions from scripts/miniatures/mounts/geometry and mounts/weapons (Invariant 1)', () => {
    expect(scriptGeometry.sculpt).toBe(sculpt);
    expect(scriptGeometry.surfaces).toBe(surfaces);
    expect(scriptGeometry.transform).toBe(transform);
    expect(scriptGeometry.MountLevel).toBe(MountLevel);
    expect(scriptGeometry.LEVELS).toBe(LEVELS);
    expect(scriptGeometry.SCULPT_DETAIL).toBe(SCULPT_DETAIL);
    expect(scriptWeapons.MODULE_STYLES).toBe(MODULE_STYLES);
    expect(scriptWeapons.MODULE_REVISION).toBe(MODULE_REVISION);
    expect(scriptWeapons.isModuleStyle).toBe(isModuleStyle);
    expect(scriptWeapons.sculptModule).toBe(sculptModule);
    expect(MODULE_STYLES.length).toBe(122);
  });

  it('transforms positions by origin + scale*R*p and rotates normals without translation or mutating inputs', () => {
    const raw = surfaces(
      sculpt(MountLevel.Board, (f) => sculptModule(f, 'laser.s2')),
      G.Upper,
    );
    expect(raw.length).toBeGreaterThan(0);
    const beforePos = raw.map((s) => new Float32Array(s.positions));
    const beforeNorm = raw.map((s) => new Float32Array(s.normals));

    // 90-degree roll around +Y forward: up = [1, 0, 0] -> right = cross(forward, up) = [0, 0, -1]
    const frame: IFrame = {
      origin: [10, 20, 30],
      forward: [0, 1, 0],
      up: [1, 0, 0],
      scale: 2,
    };
    const placed = transformByFrame(raw, frame);
    expect(placed).toHaveLength(raw.length);

    // Check first vertex & normal exact frame mapping:
    // rotation columns: right=[0,0,-1], forward=[0,1,0], up=[1,0,0]
    // R*[x,y,z] = [z, y, -x]
    const p0 = raw[0].positions;
    const n0 = raw[0].normals;
    const tp0 = placed[0].positions;
    const tn0 = placed[0].normals;
    expect(tp0[0]).toBeCloseTo(10 + 2 * p0[2], 4);
    expect(tp0[1]).toBeCloseTo(20 + 2 * p0[1], 4);
    expect(tp0[2]).toBeCloseTo(30 + 2 * -p0[0], 4);
    expect(tn0[0]).toBeCloseTo(n0[2], 4);
    expect(tn0[1]).toBeCloseTo(n0[1], 4);
    expect(tn0[2]).toBeCloseTo(-n0[0], 4);

    // Originals remain unmutated.
    raw.forEach((s, i) => {
      expect(Array.from(s.positions)).toEqual(Array.from(beforePos[i]));
      expect(Array.from(s.normals)).toEqual(Array.from(beforeNorm[i]));
    });
  });
});

describe('loadAssetSurfaces and loadBodySurfaces', () => {
  function tri(group: G, material: M, offset: number): IMiniatureSurface {
    return {
      group,
      material,
      positions: new Float32Array([
        offset,
        0,
        0,
        offset + 1,
        0,
        0,
        offset,
        1,
        0,
      ]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    };
  }

  it('loads and caches raw unnormalized surfaces for gallery prints, bare bodies, and v2 assembled mounts, honoring abort', async () => {
    const lower = tri(G.Lower, M.Frame, 0);
    const upper = tri(G.Upper, M.Armor, 2);
    const weapon = tri(G.Upper, M.Weapon, 4);
    const bodyOrder = ['upper/armor', 'lower/frame'];
    const bareHash = surfaceDigest(merge([upper, lower]));
    const assembledHash = surfaceDigest(merge([upper, lower, weapon]));

    const bodyGlbBuf = encodeMiniature([lower, upper], {
      id: 'panther-bare',
      sourceHash: bareHash,
      level: 'board',
      credit: 'Test',
    });
    const bodyGlbBytes = new Uint8Array(
      bodyGlbBuf.buffer,
      bodyGlbBuf.byteOffset,
      bodyGlbBuf.byteLength,
    ).slice();
    const bodySha = sha256(bodyGlbBytes);

    const galleryGlbBuf = encodeMiniature([lower, upper], {
      id: 'atlas-r3',
      sourceHash: 'a'.repeat(64),
      level: 'board',
      credit: 'Test',
    });
    const galleryBytes = new Uint8Array(
      galleryGlbBuf.buffer,
      galleryGlbBuf.byteOffset,
      galleryGlbBuf.byteLength,
    ).slice();
    const gallerySha = sha256(galleryBytes);

    const libBytes = encodePieceLibrary({
      bodyId: 'panther-bare',
      level: 'board',
      bodyOrder,
      pieces: [{ key: 'right-arm|ppc@1', surfaces: [weapon] }],
    });
    const libSha = sha256(libBytes);

    const bodyFiles: IMountBodyFiles = {
      id: 'panther-bare',
      baseId: 'panther-alley-cat-1',
      board: {
        sha256: bodySha,
        bytes: bodyGlbBytes.byteLength,
        surfaceHash: bareHash,
      },
      studio: {
        sha256: bodySha,
        bytes: bodyGlbBytes.byteLength,
        surfaceHash: bareHash,
      },
      boardPieces: { sha256: libSha, bytes: libBytes.byteLength },
      studioPieces: { sha256: libSha, bytes: libBytes.byteLength },
    };

    const galleryAsset: IMiniatureAsset = {
      id: 'atlas-r3',
      name: 'Atlas',
      source: 'atlas',
      original: 'atlas.stl',
      sourceHash: 'a'.repeat(64),
      board: {
        sha256: gallerySha,
        bytes: galleryBytes.byteLength,
        triangles: 2,
      },
      studio: {
        sha256: gallerySha,
        bytes: galleryBytes.byteLength,
        triangles: 2,
      },
      thumbnail: { sha256: 't'.repeat(64), bytes: 10 },
    };

    const v2Mount: IMiniatureAsset = {
      id: 'trial-panther-9r',
      name: 'PPC',
      source: 'panther-alley-cat-1',
      original: 'panther.stl',
      sourceHash: 'b'.repeat(64),
      mountTrial: {
        stockId: 'panther-pnt-9r',
        baseId: 'panther-alley-cat-1',
        rosterHash: 'r'.repeat(64),
        surfaceHashes: { board: assembledHash, studio: assembledHash },
        parts: { body: 'panther-bare', pieces: ['right-arm|ppc@1'] },
      },
      board: { sha256: 'c'.repeat(64), bytes: 100, triangles: 3 },
      studio: { sha256: 'd'.repeat(64), bytes: 100, triangles: 3 },
      thumbnail: { sha256: 'e'.repeat(64), bytes: 10 },
    };

    const files = new Map<string, Uint8Array>([
      [assetUrl(galleryAsset, 'board'), galleryBytes],
      [
        mountPartPath('panther-bare', 'board') + '?v=' + bodySha.slice(0, 16),
        bodyGlbBytes,
      ],
      [
        mountPartPath('panther-bare', 'boardPieces') +
          '?v=' +
          libSha.slice(0, 16),
        libBytes,
      ],
    ]);

    const get = jest.fn(async (url: string) => {
      const bytes = files.get(url);
      if (!bytes)
        return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
      return { ok: true, arrayBuffer: async () => bytes.slice().buffer };
    });

    const loader = createModelLoader(get, (id) =>
      id === 'panther-bare' ? bodyFiles : undefined,
    );

    // 1. Gallery asset raw surfaces (cached on repeat call)
    const gal1 = await loader.loadAssetSurfaces(galleryAsset, 'board');
    const gal2 = await loader.loadAssetSurfaces(galleryAsset, 'board');
    expect(gal1).toBe(gal2);
    expect(gal1).toHaveLength(2);
    expect(Array.from(gal1![0].positions)).toEqual(Array.from(lower.positions));

    // 2. Bare body surfaces (cached on repeat call)
    const body1 = await loader.loadBodySurfaces(bodyFiles, 'board');
    const body2 = await loader.loadBodySurfaces(bodyFiles, 'board');
    expect(body1).toBe(body2);
    expect(body1).toHaveLength(2);

    // 3. v2 assembled mount reuses cached bare body + fetches library once
    const assembled = await loader.loadAssetSurfaces(v2Mount, 'board');
    expect(assembled).toBeDefined();
    expect(surfaceDigest(assembled!)).toBe(assembledHash);
    expect(get).toHaveBeenCalledTimes(3); // gallery + body + library

    // 4. Aborted signal resolves to undefined without fetching
    const aborted = new AbortController();
    aborted.abort();
    expect(
      await loader.loadAssetSurfaces(galleryAsset, 'studio', aborted.signal),
    ).toBeUndefined();
    expect(
      await loader.loadBodySurfaces(bodyFiles, 'studio', aborted.signal),
    ).toBeUndefined();
    expect(get).toHaveBeenCalledTimes(3);
  });
});
