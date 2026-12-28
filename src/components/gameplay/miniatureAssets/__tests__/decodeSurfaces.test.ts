import { readFileSync } from 'node:fs';

import type { IMiniatureIdentity, IMiniatureSurface } from '../format';
import type { IMiniatureAsset, IMountManifest } from '../pack';

import installedMounts from '../../../../../public/miniature-mounts/manifest.json';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { stockModel } from '../catalog';
import { decodeMiniature, decodeSurfaces, partsFromSurfaces } from '../decode';
import { encodeMiniature } from '../encode';
import { assetIdentity, assetPath, mountPartPath } from '../pack';
import { surfaceDigest } from '../surfaces';
import { itWithModels } from './modelFiles.test-support';
import { tri } from './triangle.test-support';

function sampleSurfaces(): IMiniatureSurface[] {
  return [
    {
      group: G.Lower,
      material: M.Frame,
      positions: new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 1]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
    },
    {
      group: G.Upper,
      material: M.Armor,
      positions: new Float32Array([-1, -0, 2, 1, 0, 2, 0, 1, 4]),
      normals: new Float32Array([0, -1, 0, 0, -1, 0, 0, -1, 0]),
      indices: new Uint32Array([0, 1, 2]),
    },
  ];
}

describe('decodeSurfaces and partsFromSurfaces', () => {
  const identity: IMiniatureIdentity = {
    id: 'test-bare',
    sourceHash: 'abc123',
    level: 'board',
  };

  it('decodes raw unnormalized surfaces with Uint32 indices and no winding flip from ArrayBuffer or unaligned Uint8Array', () => {
    const raw = sampleSurfaces();
    const glb = encodeMiniature(raw, { ...identity, credit: 'Test Credit' });
    const bytes = new Uint8Array(glb.buffer, glb.byteOffset, glb.byteLength);

    const fromBuffer = decodeSurfaces(bytes.slice().buffer, identity);
    expect(fromBuffer).toHaveLength(2);
    expect(fromBuffer[0].group).toBe(G.Lower);
    expect(fromBuffer[0].material).toBe(M.Frame);
    expect(fromBuffer[0].indices).toBeInstanceOf(Uint32Array);
    expect(Array.from(fromBuffer[0].indices)).toEqual([0, 1, 2]);
    expect(Array.from(fromBuffer[0].positions)).toEqual(
      Array.from(raw[0].positions),
    );
    expect(Array.from(fromBuffer[1].positions)).toEqual(
      Array.from(raw[1].positions),
    );
    // Signed zero bit-preservation through toGltf / fromGltf
    expect(Object.is(fromBuffer[1].positions[1], -0)).toBe(true);

    // Unaligned Uint8Array slice (byteOffset = 3)
    const padded = new Uint8Array(bytes.byteLength + 5);
    padded.set(bytes, 3);
    const fromSlice = decodeSurfaces(
      padded.subarray(3, 3 + bytes.byteLength),
      identity,
    );
    expect(fromSlice).toEqual(fromBuffer);
  });

  it('preserves signed zero when normalizing a flat face with mixed zero coordinates', () => {
    const face = tri(G.Lower, M.Frame, 0);
    face.positions[2] = -0;
    const bytes = encodeMiniature([face], {
      ...identity,
      credit: 'Test Credit',
    });
    const [part] = decodeMiniature(bytes, identity);
    expect(part.center[2]).toBe(0);
    expect(part.skin.positions[2]).toBe(-0);
  });

  it('partsFromSurfaces copies before normalizing so repeated calls never mutate cached surfaces', () => {
    const raw = sampleSurfaces();
    const posSnapshot = raw.map((s) => new Float32Array(s.positions));
    const normSnapshot = raw.map((s) => new Float32Array(s.normals));
    const idxSnapshot = raw.map((s) => new Uint32Array(s.indices));

    const first = partsFromSurfaces('mount-x', raw);
    const second = partsFromSurfaces('mount-x', raw);

    expect(first).toEqual(second);
    expect(first[0].assetId).toBe('mount-x');
    expect(first[1].assetId).toBe('mount-x');
    // Winding is reversed in partsFromSurfaces, while raw stays untouched
    expect(Array.from(first[0].skin.indices)).toEqual([0, 2, 1]);
    for (let i = 0; i < raw.length; i++) {
      expect(Array.from(raw[i].positions)).toEqual(Array.from(posSnapshot[i]));
      expect(Array.from(raw[i].normals)).toEqual(Array.from(normSnapshot[i]));
      expect(Array.from(raw[i].indices)).toEqual(Array.from(idxSnapshot[i]));
    }
  });

  it('decodeMiniature deep-equals partsFromSurfaces(expected.id, decodeSurfaces(bytes, expected))', () => {
    const raw = sampleSurfaces();
    const glb = encodeMiniature(raw, { ...identity, credit: 'Test Credit' });
    const buf = new Uint8Array(glb).buffer;

    const viaDecode = decodeMiniature(buf, identity);
    expect(viaDecode.map((part) => part.id)).toEqual([
      'model/test-bare/lower/frame',
      'model/test-bare/upper/armor',
    ]);
    const viaSplit = partsFromSurfaces(
      identity.id,
      decodeSurfaces(buf, identity),
    );
    expect(viaDecode).toEqual(viaSplit);
  });

  itWithModels(
    'matches decodeMiniature across installed gallery and mount GLBs and any manifest mountBodies bare hashes',
    () => {
      const manifest = installedMounts as unknown as IMountManifest;
      const sampleAssets: readonly IMiniatureAsset[] = [
        stockModel('atlas-as7-d')!,
        ...manifest.models.filter((m) => !m.mountTrial?.parts).slice(0, 3),
      ];
      for (const asset of sampleAssets) {
        for (const level of ['board', 'studio'] as const) {
          const data = readFileSync('public' + assetPath(asset, level));
          const bytes = new Uint8Array(
            data.buffer,
            data.byteOffset,
            data.byteLength,
          );
          const expected = assetIdentity(asset, level);
          expect(decodeMiniature(bytes, expected)).toEqual(
            partsFromSurfaces(expected.id, decodeSurfaces(bytes, expected)),
          );
        }
      }
      for (const body of manifest.mountBodies ?? []) {
        for (const level of ['board', 'studio'] as const) {
          const data = readFileSync('public' + mountPartPath(body.id, level));
          const surfaces = decodeSurfaces(data, {
            id: body.id,
            sourceHash: body[level].surfaceHash,
            level,
          });
          expect(surfaceDigest(surfaces)).toBe(body[level].surfaceHash);
        }
      }
    },
  );
});
