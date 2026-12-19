/**
 * Sculpt, bucket and place mount geometry. Each step keeps the vertex order
 * and float32 rounding of the reviewed pilot so assemblies stay bitwise
 * reproducible.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IAuthoredPart } from '@/components/gameplay/miniatureWorkshop/sculpture/surface';
import type { IPartTilt } from '@/components/gameplay/tabletop/mechKitParts';

import {
  G,
  Sculpt,
  UNIT,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';
import { orient, type V3 } from '@/components/gameplay/tabletop/mechMeshGround';

/** The two published detail levels and their sculpture detail. */
export enum MountLevel {
  Board = 'board',
  Studio = 'studio',
}
export const LEVELS = [MountLevel.Board, MountLevel.Studio] as const;
export const SCULPT_DETAIL = {
  [MountLevel.Board]: 1,
  [MountLevel.Studio]: 4,
} as const;

/** Author in module units. One module unit is `UNIT` sculpture units. */
export function sculpt(
  level: MountLevel,
  author: (f: Sculpt) => void,
): IAuthoredPart[] {
  const parts: IAuthoredPart[] = [];
  const f = new Sculpt(parts, SCULPT_DETAIL[level], G.Upper).map(
    'sample',
    (p) => p.map((t) => t / UNIT) as unknown as V3,
  );
  author(f);
  return parts;
}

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

/** Expand authored parts to surfaces in module coordinates. Model space
 * reverses winding relative to the sculpture, as in the gallery. */
export function surfaces(
  parts: readonly IAuthoredPart[],
  group = G.Upper,
): IMiniatureSurface[] {
  const buckets = new Map<string, IMiniatureSurface[]>();
  for (const part of parts) {
    const material = part.material,
      key = group + '/' + material;
    const src = part.skin;
    const v = new Float32Array(src.positions.length);
    for (let j = 0; j < v.length; j++)
      v[j] = src.positions[j] * part.size[j % 3] + part.center[j % 3];
    const i = new Uint32Array(src.indices.length);
    for (let j = 0; j < i.length; j += 3) {
      i[j] = src.indices[j];
      i[j + 1] = src.indices[j + 2];
      i[j + 2] = src.indices[j + 1];
    }
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push({
      positions: v,
      normals: src.normals,
      indices: i,
      group,
      material,
    });
  }
  return merge([...buckets.values()].flat());
}

/** The assembled surface digest: positions, indices and normals of each
 * surface in order, as raw bytes. It identifies geometry before encoding. */
export function surfaceDigest(input: readonly IMiniatureSurface[]): string {
  const hash = createHash('sha256');
  for (const s of input)
    for (const t of [s.positions, s.indices, s.normals])
      hash.update(new Uint8Array(t.buffer, t.byteOffset, t.byteLength));
  return hash.digest('hex');
}

/** Place surfaces with `origin + scale × R × p`, where `orient` evaluates
 * `R` for the tilt. Normals rotate without translation. Each surface keeps
 * its pose group, which the seat chose when its hardware was sculpted. */
export function transform(
  input: readonly IMiniatureSurface[],
  origin: V3,
  scale: number,
  tilt: IPartTilt,
): IMiniatureSurface[] {
  // `orient` reads only the tilt fields of a part.
  const axes = tilt as Parameters<typeof orient>[1];
  function put(arr: Float32Array, isPoint: boolean) {
    const v = new Float32Array(arr.length);
    for (let i = 0; i < v.length; i += 3) {
      const P = orient([arr[i], arr[i + 1], arr[i + 2]], axes);
      for (let k = 0; k < 3; k++)
        v[i + k] = isPoint ? origin[k] + P[k] * scale : P[k];
    }
    return v;
  }
  return input.map((s) => ({
    ...s,
    positions: put(s.positions, true),
    normals: put(s.normals, false),
  }));
}
