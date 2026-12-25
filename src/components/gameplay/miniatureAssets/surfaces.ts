/**
 * Shared surface merging and SHA-256 surface digesting for runtime mount
 * assembly and offline miniature build scripts. Browser-safe (js-sha256).
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { sha256 } from 'js-sha256';

import type { FrameVec3 } from '../miniatureHierarchy/frames';
import type { MechPartGroup } from '../tabletop/mechKitParts';
import type { IMiniatureSurface } from './format';

/** Bounds of the vertices actually used by one pose group. */
export function groupBounds(
  surfaces: readonly IMiniatureSurface[],
  group: MechPartGroup,
): { readonly lo: FrameVec3; readonly hi: FrameVec3; readonly has: boolean } {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let has = false;
  for (const s of surfaces) {
    if (s.group !== group || s.indices.length === 0) continue;
    for (let i = 0; i < s.indices.length; i++) {
      const v = s.indices[i];
      for (let d = 0; d < 3; d++) {
        const c = s.positions[3 * v + d];
        if (c < lo[d]) lo[d] = c;
        if (c > hi[d]) hi[d] = c;
      }
      has = true;
    }
  }
  return { lo, hi, has };
}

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
      const from = item.indices,
        offset = a / 3;
      for (let i = 0; i < from.length; i++) indices[b++] = from[i] + offset;
      a += item.positions.length;
    }
    return { group, material, positions, normals, indices };
  });
}

/** SHA-256 over positions, indices and normals of each surface in order, as
 * raw little-endian bytes, through js-sha256. Indices are hashed as Uint32:
 * a Uint16Array is widened first. Every view honours byteOffset/byteLength.
 * All bytes go in at once: given a whole message, js-sha256 uses Node's own
 * hash, but its incremental hash is always the far slower JavaScript one. */
export function surfaceDigest(input: readonly DigestableSurface[]): string {
  const views = input.flatMap((s) => [
    s.positions,
    s.indices instanceof Uint16Array ? new Uint32Array(s.indices) : s.indices,
    s.normals,
  ]);
  const bytes = new Uint8Array(views.reduce((n, v) => n + v.byteLength, 0));
  let at = 0;
  for (const { buffer, byteOffset, byteLength } of views) {
    bytes.set(new Uint8Array(buffer, byteOffset, byteLength), at);
    at += byteLength;
  }
  return sha256(bytes);
}
