/**
 * Single-owner browser-safe weapon sculpting, bucketing and placement helpers.
 * Each moved step preserves exact vertex order and float32 rounding so all
 * approved mount assemblies stay bitwise reproducible.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import type { IFrame } from '../miniatureHierarchy/frames';
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IPartTilt } from '../tabletop/mechKitParts';
import type { IMiniatureSurface } from './format';

import { applyFrame, rotateDirection } from '../miniatureHierarchy/frames';
import { G, Sculpt, UNIT } from '../miniatureWorkshop/sculpture/sculpt';
import { orient, type V3 } from '../tabletop/mechMeshGround';
import { merge } from './surfaces';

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

/** Place surfaces into body coordinates via `applyFrame` / `rotateDirection`
 * from `miniatureHierarchy/frames.ts` (single owner). Never mutates inputs. */
export function transformByFrame(
  input: readonly IMiniatureSurface[],
  frame: IFrame,
): IMiniatureSurface[] {
  return input.map((s) => {
    const positions = new Float32Array(s.positions.length);
    const normals = new Float32Array(s.normals.length);
    for (let i = 0; i < s.positions.length; i += 3) {
      const p = applyFrame(frame, [
        s.positions[i],
        s.positions[i + 1],
        s.positions[i + 2],
      ]);
      positions[i] = p[0];
      positions[i + 1] = p[1];
      positions[i + 2] = p[2];
      const n = rotateDirection(frame, [
        s.normals[i],
        s.normals[i + 1],
        s.normals[i + 2],
      ]);
      normals[i] = n[0];
      normals[i + 1] = n[1];
      normals[i + 2] = n[2];
    }
    return {
      group: s.group,
      material: s.material,
      positions,
      normals,
      indices: new Uint32Array(s.indices),
    };
  });
}
