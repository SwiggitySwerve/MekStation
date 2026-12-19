/**
 * Shared surface merging and SHA-256 surface digesting for runtime mount
 * assembly and offline miniature build scripts. Browser-safe (js-sha256).
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { sha256 } from 'js-sha256';

import type { IMiniatureSurface } from './format';

/** Surface shape accepted by `surfaceDigest` (allows Uint16 or Uint32 indices). */
export type DigestableSurface = Omit<IMiniatureSurface, 'indices'> & {
  readonly indices: Uint32Array | Uint16Array;
};

/** Concatenate surfaces that share a group and material, in first-seen order. */
export function merge(
  input: readonly IMiniatureSurface[],
): IMiniatureSurface[] {
  const buckets = new Map<string, IMiniatureSurface[]>();
  for (const s of input) {
    const key = s.group + '/' + s.material;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(s);
  }
  return [...buckets.values()].map((items) => {
    const { group, material } = items[0];
    const indices = new Uint32Array(
      items.reduce((n, x) => n + x.indices.length, 0),
    );
    const positions = new Float32Array(
        items.reduce((n, x) => n + x.positions.length, 0),
      ),
      normals = new Float32Array(positions.length);
    let a = 0,
      b = 0;
    for (const item of items) {
      positions.set(item.positions, a);
      normals.set(item.normals, a);
      for (const i of item.indices) indices[b++] = i + a / 3;
      a += item.positions.length;
    }
    return { group, material, positions, normals, indices };
  });
}

/** SHA-256 over positions, indices and normals of each surface in order, as
 * raw little-endian bytes, through js-sha256. Indices are hashed as Uint32:
 * a Uint16Array is widened first. Every view honours byteOffset/byteLength. */
export function surfaceDigest(input: readonly DigestableSurface[]): string {
  const hash = sha256.create();
  for (const s of input) {
    const indices =
      s.indices instanceof Uint16Array ? new Uint32Array(s.indices) : s.indices;
    for (const t of [s.positions, indices, s.normals]) {
      hash.update(new Uint8Array(t.buffer, t.byteOffset, t.byteLength));
    }
  }
  return hash.hex();
}
