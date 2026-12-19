/**
 * Tests for shared surface merging and SHA-256 surface digesting.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMiniatureSurface } from '../format';

import {
  merge as geometryMerge,
  surfaceDigest as geometrySurfaceDigest,
} from '../../../../../scripts/miniatures/mounts/geometry';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { merge, surfaceDigest } from '../surfaces';

function nodeCryptoSurfaceDigest(input: readonly IMiniatureSurface[]): string {
  const hash = createHash('sha256');
  for (const s of input) {
    for (const t of [s.positions, s.indices, s.normals]) {
      hash.update(new Uint8Array(t.buffer, t.byteOffset, t.byteLength));
    }
  }
  return hash.digest('hex');
}

function makeSurface(
  group: MechPartGroup,
  material: MechPartMaterial,
  positions: readonly number[],
  normals: readonly number[],
  indices: readonly number[],
): IMiniatureSurface {
  return {
    group,
    material,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

describe('surfaces', () => {
  it('merges surfaces by (group, material) in first-seen bucket order and offsets indices', () => {
    const a = makeSurface(
      MechPartGroup.Lower,
      MechPartMaterial.Frame,
      [0, 0, 0, 1, 0, 0, 0, 1, 0],
      [0, 0, 1, 0, 0, 1, 0, 0, 1],
      [0, 1, 2],
    );
    const b = makeSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [2, 0, 0, 3, 0, 0, 2, 1, 0],
      [0, 1, 0, 0, 1, 0, 0, 1, 0],
      [0, 1, 2],
    );
    const c = makeSurface(
      MechPartGroup.Lower,
      MechPartMaterial.Frame,
      [4, 0, 0, 5, 0, 0, 4, 1, 0, 5, 1, 0],
      [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1],
      [0, 1, 2, 1, 3, 2],
    );

    const merged = merge([a, b, c]);
    expect(merged).toHaveLength(2);
    expect(merged[0].group).toBe(MechPartGroup.Lower);
    expect(merged[0].material).toBe(MechPartMaterial.Frame);
    expect(merged[1].group).toBe(MechPartGroup.Upper);
    expect(merged[1].material).toBe(MechPartMaterial.Armor);

    expect(Array.from(merged[0].positions)).toEqual([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 4, 0, 0, 5, 0, 0, 4, 1, 0, 5, 1, 0,
    ]);
    expect(Array.from(merged[0].indices)).toEqual([0, 1, 2, 3, 4, 5, 4, 6, 5]);
    expect(merged[0].indices).toBeInstanceOf(Uint32Array);
    expect(Array.from(merged[1].indices)).toEqual([0, 1, 2]);
  });

  it('returns an empty array when merging empty input', () => {
    expect(merge([])).toEqual([]);
  });

  it('matches node:crypto sha256 bit-for-bit including nonzero byteOffset views', () => {
    // Allocate one shared buffer filled with sentinel garbage so ignoring
    // byteOffset or byteLength produces a different hash.
    const raw = new ArrayBuffer(256);
    new Uint8Array(raw).fill(0xab);

    const positions = new Float32Array(raw, 16, 9);
    positions.set([0.25, -1.5, 3.75, 1.0, 2.0, -0.5, -2.25, 0.0, 4.125]);
    const normals = new Float32Array(raw, 64, 9);
    normals.set([0, 0, 1, 0, 1, 0, 1, 0, 0]);
    const indices = new Uint32Array(raw, 128, 3);
    indices.set([0, 2, 1]);

    const fixture: IMiniatureSurface[] = [
      {
        group: MechPartGroup.Upper,
        material: MechPartMaterial.Weapon,
        positions,
        normals,
        indices,
      },
      makeSurface(
        MechPartGroup.Lower,
        MechPartMaterial.Armor,
        [-1, -2, -3, 0.5, 0.25, 0.125, 3, 2, 1],
        [1, 0, 0, 0, 1, 0, 0, 0, 1],
        [2, 1, 0],
      ),
    ];

    expect(positions.byteOffset).toBe(16);
    expect(normals.byteOffset).toBe(64);
    expect(indices.byteOffset).toBe(128);
    expect(surfaceDigest(fixture)).toBe(nodeCryptoSurfaceDigest(fixture));
  });

  it('widens Uint16Array indices (including nonzero byteOffset) to match Uint32Array digest', () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);

    const u32Surface: IMiniatureSurface = {
      group: MechPartGroup.Upper,
      material: MechPartMaterial.Armor,
      positions,
      normals,
      indices: new Uint32Array([0, 1, 2]),
    };

    const raw = new ArrayBuffer(32);
    new Uint8Array(raw).fill(0xff);
    const u16Indices = new Uint16Array(raw, 6, 3);
    u16Indices.set([0, 1, 2]);

    const u16Surface = {
      group: MechPartGroup.Upper,
      material: MechPartMaterial.Armor,
      positions,
      normals,
      indices: u16Indices,
    };

    expect(u16Indices.byteOffset).toBe(6);
    expect(surfaceDigest([u16Surface])).toBe(surfaceDigest([u32Surface]));
    expect(surfaceDigest([u16Surface])).toBe(
      nodeCryptoSurfaceDigest([u32Surface]),
    );
  });

  it('is sensitive to surface ordering and geometry mutations', () => {
    const a = makeSurface(
      MechPartGroup.Lower,
      MechPartMaterial.Armor,
      [0, 0, 0, 1, 0, 0, 0, 1, 0],
      [0, 0, 1, 0, 0, 1, 0, 0, 1],
      [0, 1, 2],
    );
    const b = makeSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Weapon,
      [2, 0, 0, 3, 0, 0, 2, 1, 0],
      [0, 1, 0, 0, 1, 0, 0, 1, 0],
      [0, 1, 2],
    );
    const bShifted = makeSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Weapon,
      [2.001, 0, 0, 3, 0, 0, 2, 1, 0],
      [0, 1, 0, 0, 1, 0, 0, 1, 0],
      [0, 1, 2],
    );

    expect(surfaceDigest([a, b])).not.toBe(surfaceDigest([b, a]));
    expect(surfaceDigest([a, b])).not.toBe(surfaceDigest([a, bShifted]));
  });

  it('is the single owner re-exported by scripts/miniatures/mounts/geometry.ts', () => {
    expect(geometryMerge).toBe(merge);
    expect(geometrySurfaceDigest).toBe(surfaceDigest);
  });
});
