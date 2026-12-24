/**
 * Offline only. One uniform transform keeps the source silhouette intact.
 * Work in hundredths of body height for the paint masks and pivot, then
 * scale to tabletop units. The board applies its own tonnage scale once.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { MeshoptSimplifier } from 'meshoptimizer';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  MechPartMaterial as M,
  Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import type { IIndexedMesh } from './stl';

import { connectedVertices } from './articulation';
import { partition } from './partition';
export { readStl } from './stl';

export interface IPaintRegion {
  readonly material: M;
  readonly min: Vec3;
  readonly max: Vec3;
  /** Mirror a pair about the model's centre line. */
  readonly both?: boolean;
}
export interface IModelTreatment {
  readonly forward: '+x' | '-x' | '+y' | '-y';
  readonly yaw?: number;
  readonly waist: number;
  /** A fixed quadruped frame has no horizontal torso bearing. */
  readonly rigid?: boolean;
  /** An assembled STL starts with the fixed part, then the complete
   * moving assembly. Count decoded triangles, excluding empty facets. */
  readonly baseTriangles?: number;
  readonly height: number;
  /** Shift the torso bearing from the centre of the print's bounding box. */
  readonly pivot?: readonly [number, number];
  /** Some artists name a common rotation centre across all poses. */
  readonly useSourceOrigin?: boolean;
  /** Outboard forearms may hang below the torso bearing. */
  readonly arms?: readonly [reach: number, bottom: number];
  /** Only include arm shells in front of this plane, for rear-swept legs. */
  readonly armForward?: number;
  /** A curled hand may extend forward beyond the knee but inside the hip line. */
  readonly reachingArms?: readonly [front: number, bottom: number];
  /** A second cut level outside `reach`: lower where wrists join a hip,
   * higher where hips rise beside a hanging belly. */
  readonly fusedArms?: readonly [reach: number, bottom: number];
  /** Select entire connected shells by centre instead of clipping triangles. */
  readonly paintShells?: boolean;
  /** Retain whole glass and rim pieces touching the cockpit on reduced meshes. */
  readonly preserveCockpit?: readonly [number, number, number, number, number];
  readonly paint: readonly IPaintRegion[];
  /** Source Z of the highest face of a print plinth, if present. */
  readonly baseTop?: number;
  /** Remove whole disconnected shells below this height, retaining embedded feet. */
  readonly plinthTop?: number;
  /** Limit the radius uniformly before the shared live tonnage transform. */
  readonly radius?: number;
}

function withoutBase(raw: IIndexedMesh, profile: IModelTreatment) {
  const { positions, indices } = raw;
  const top = profile.plinthTop ?? profile.baseTop;
  if (top === undefined) return raw;
  const root =
    profile.plinthTop === undefined
      ? undefined
      : connectedVertices(positions.length / 3, indices);
  const body = new Set<number>();
  if (root)
    for (const i of indices) if (positions[i * 3 + 2] > top) body.add(root(i));
  const kept = new Uint32Array(indices.length);
  let n = 0;
  for (let i = 0; i < indices.length; i += 3) {
    if (
      root
        ? !body.has(root(indices[i]))
        : Math.max(
            positions[3 * indices[i] + 2],
            positions[3 * indices[i + 1] + 2],
            positions[3 * indices[i + 2] + 2],
          ) <= top
    )
      continue;
    kept[n++] = indices[i];
    kept[n++] = indices[i + 1];
    kept[n++] = indices[i + 2];
  }
  if (!n) throw Error('Removing the print base left no triangles');
  return { positions, indices: kept.subarray(0, n) };
}

/** Degrees the upright turn rotates a print about +Z so that its front
 * faces +Y, including any extra yaw. */
export function uprightDegrees(
  profile: Pick<IModelTreatment, 'forward' | 'yaw'>,
): number {
  return (
    { '+y': 0, '-y': 180, '+x': 90, '-x': -90 }[profile.forward] +
    (profile.yaw ?? 0)
  );
}

function upright(raw: IIndexedMesh, profile: IModelTreatment): IIndexedMesh {
  const { positions: src, indices } = withoutBase(raw, profile);
  const angle = (uprightDegrees(profile) * Math.PI) / 180;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const out = new Float32Array(src.length);
  for (let k = 0; k < src.length; k += 3) {
    out[k] = c * src[k] - s * src[k + 1];
    out[k + 1] = s * src[k] + c * src[k + 1];
    out[k + 2] = Math.max(profile.baseTop ?? -Infinity, src[k + 2]);
  }
  const low: V3 = [Infinity, Infinity, Infinity],
    high: V3 = [-Infinity, -Infinity, -Infinity];
  for (const index of indices)
    for (let j = 0; j < 3; j++) {
      const v = out[3 * index + j];
      low[j] = Math.min(low[j], v);
      high[j] = Math.max(high[j], v);
    }
  const scale = 100 / (high[2] - low[2]);
  if (
    !Number.isFinite(scale) ||
    scale <= 0 ||
    high.some((v, j) => v === low[j])
  )
    throw Error('Invalid 3D extent');
  const x = profile.useSourceOrigin ? 0 : (low[0] + high[0]) / 2,
    y = profile.useSourceOrigin ? 0 : (low[1] + high[1]) / 2;
  for (let k = 0; k < out.length; k += 3) {
    out[k] = (out[k] - x) * scale - (profile.pivot?.[0] ?? 0);
    out[k + 1] = (out[k + 1] - y) * scale - (profile.pivot?.[1] ?? 0);
    out[k + 2] = (out[k + 2] - low[2]) * scale;
  }
  return { positions: out, indices };
}

function simplify(
  input: IIndexedMesh,
  target: number,
  baseTriangles: number | undefined,
  cockpit?: IModelTreatment['preserveCockpit'],
) {
  const reduce = (indices: Uint32Array, limit: number) =>
    indices.length > limit * 3
      ? MeshoptSimplifier.simplify(
          indices,
          input.positions,
          3,
          limit * 3,
          0.012,
        )[0]
      : indices.slice();
  if (cockpit && baseTriangles === undefined) {
    const [x, y, z, width, h] = cockpit;
    const { positions, indices } = input;
    const root = connectedVertices(positions.length / 3, indices);
    const kept = new Set<number>();
    for (let i = 0; i < positions.length; i += 3)
      if (
        Math.abs(positions[i] - x) <= width &&
        positions[i + 1] >= y &&
        Math.abs(positions[i + 2] - z) <= Math.abs(h)
      )
        kept.add(root(i / 3));
    // Split only between disconnected pieces, so simplification cannot open a seam.
    // Reserve at most a sixth of the target for the cockpit before reducing the hull.
    const glass = reduce(
      indices.filter((i) => kept.has(root(i))),
      Math.ceil(target / 6),
    );
    const rest = indices.filter((i) => !kept.has(root(i)));
    const reduced = reduce(rest, Math.max(1, target - glass.length / 3));
    const combined = new Uint32Array(glass.length + reduced.length);
    combined.set(reduced);
    combined.set(glass, reduced.length);
    return { indices: combined };
  }
  if (baseTriangles === undefined)
    return { indices: reduce(input.indices, target) };

  // Simplify each part independently so neither the order of the
  // simplifier's output nor coincident vertices can change ownership.
  const split = baseTriangles * 3;
  const budget = Math.round((target * split) / input.indices.length);
  const lower = reduce(input.indices.subarray(0, split), Math.max(1, budget));
  const upper = reduce(
    input.indices.subarray(split),
    Math.max(1, target - budget),
  );
  if (!lower.length || !upper.length)
    throw Error('Empty miniature assembly part');
  const indices = new Uint32Array(lower.length + upper.length);
  indices.set(lower);
  indices.set(upper, lower.length);
  return { indices, baseTriangles: lower.length / 3 };
}

export async function prepareSculpture(
  raw: IIndexedMesh,
  profile: IModelTreatment,
  targetTriangles: number,
): Promise<readonly IMiniatureSurface[]> {
  if (
    profile.baseTriangles !== undefined &&
    (!Number.isSafeInteger(profile.baseTriangles) ||
      profile.baseTriangles <= 0 ||
      profile.baseTriangles >= raw.indices.length / 3 ||
      profile.rigid ||
      profile.arms ||
      profile.reachingArms ||
      profile.armForward !== undefined ||
      profile.fusedArms ||
      profile.baseTop !== undefined ||
      profile.plinthTop !== undefined)
  )
    throw Error(
      'Invalid miniature part boundary or conflicting base treatment',
    );
  const input = upright(raw, profile);
  await MeshoptSimplifier.ready;
  if (!MeshoptSimplifier.supported)
    throw Error('Mesh simplification needs WebAssembly');
  const { indices, baseTriangles } = simplify(
    input,
    targetTriangles,
    profile.baseTriangles,
    profile.preserveCockpit,
  );
  const [remap, count] = MeshoptSimplifier.compactMesh(indices);
  const positions = new Float32Array(3 * count);
  let minZ = Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < remap.length; i++) {
    const j = remap[i];
    if (j >= count) continue;
    positions[3 * j] = input.positions[3 * i];
    positions[3 * j + 1] = input.positions[3 * i + 1];
    const z = (positions[3 * j + 2] = input.positions[3 * i + 2]);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const scale = 100 / (maxZ - minZ);
  let r2 = 0;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] *= scale;
    positions[i + 1] *= scale;
    positions[i + 2] = (positions[i + 2] - minZ) * scale;
    r2 = Math.max(r2, positions[i] ** 2 + positions[i + 1] ** 2);
  }
  const height = profile.radius
    ? Math.min(profile.height, (profile.radius * 100) / Math.sqrt(r2))
    : profile.height;
  return partition(
    { positions, indices },
    { ...profile, height, baseTriangles },
  );
}
