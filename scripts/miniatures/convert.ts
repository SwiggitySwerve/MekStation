/**
 * Offline only. One uniform transform keeps the source silhouette intact.
 * Work in hundredths of body height for the paint masks and pivot, then
 * scale to tabletop units. The board applies its own tonnage scale once.
 */
import { MeshoptSimplifier } from 'meshoptimizer';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  MechPartGroup as G,
  MechPartMaterial as M,
  Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import type { ISculptedBody } from './bodies/sculpted';
import type { IIndexedMesh } from './stl';

import { connectedVertices } from './articulation';
import { simplifyBoardParts, splitBoardParts } from './boardParts';
import { repairedBoardParts, repairSource } from './bodyRepairs';
import { partition } from './partition';
export { readStl } from './stl';

export const TRIANGLE_TARGETS = { board: 8800, studio: 42000 } as const;

export interface IPaintRegion {
  readonly material: M;
  readonly min: Vec3;
  readonly max: Vec3;
  /** Mirror a pair about the model's centre line. */
  readonly both?: boolean;
}
export interface IVertexFinish {
  readonly group: G;
  readonly material: M;
}
export interface IModelTreatment {
  /** Triangle indices of complete source parts to keep within the target. */
  readonly keepFaces?: ReadonlySet<number>;
  /** Source face counts in order, for separate simplification on the board. */
  readonly boardParts?: readonly number[];
  /** Restore damaged shells and close split source edges on selected sculptures. */
  readonly repairs?: ISculptedBody['repairs'];
  /** Paint by whole part, for a body whose parts are named. It replaces `paint`. */
  readonly vertexFinishes?: (
    source: IIndexedMesh,
    remap: Uint32Array,
  ) => readonly IVertexFinish[];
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
  /** Wrists joined directly to a hip need a lower cut outboard of the leg. */
  readonly fusedArms?: readonly [reach: number, bottom: number];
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

/** Align the source before reduction, preserving the original vertex indices. */
export function upright(
  raw: IIndexedMesh,
  profile: IModelTreatment,
): IIndexedMesh {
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
  { baseTriangles, keepFaces, boardParts }: IModelTreatment,
  boardReduction: boolean,
) {
  if (boardParts) {
    const parts = splitBoardParts(input.indices, boardParts, keepFaces);
    if (boardReduction)
      return { indices: simplifyBoardParts(input.positions, parts, target) };
  }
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
  // Keep the original contact faces of thin fittings. Simplify the rest
  // together with the remaining budget and the same source vertex numbers.
  if (keepFaces?.size && boardReduction) {
    if (keepFaces.size >= target)
      throw Error('No triangle budget left after retaining attachment faces');
    const fixed = new Uint32Array(3 * keepFaces.size);
    const rest = new Uint32Array(input.indices.length - fixed.length);
    let f = 0,
      r = 0;
    for (let i = 0; i < input.indices.length; i += 3) {
      const keep = keepFaces.has(i / 3);
      for (let j = i; j < i + 3; j++) {
        if (keep) fixed[f++] = input.indices[j];
        else rest[r++] = input.indices[j];
      }
    }
    const reduced = reduce(rest, target - keepFaces.size);
    const indices = new Uint32Array(reduced.length + fixed.length);
    indices.set(reduced);
    indices.set(fixed, reduced.length);
    return { indices };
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

function reduceSculpture(
  raw: IIndexedMesh,
  input: IIndexedMesh,
  profile: IModelTreatment,
  target: number,
) {
  const board =
    target <= TRIANGLE_TARGETS.board && input.indices.length > target * 3;
  const { repairs } = profile;
  if (!repairs || (!board && !repairs.splitEdges?.length))
    return simplify(input, target, profile, board);

  const source = { ...repairSource(raw, repairs), positions: input.positions };
  if (!board) return simplify(source, target, profile, false);

  // Use the original indices for the first board pass. Even a local edge
  // split can change which unrelated faces a global simplifier removes.
  const first = simplify(input, target, profile, true);
  const parts = repairedBoardParts(source, first.indices, profile.keepFaces);
  return { indices: simplifyBoardParts(input.positions, parts, target) };
}

export async function prepareSculpture(
  raw: IIndexedMesh,
  profile: IModelTreatment,
  targetTriangles: number,
): Promise<readonly IMiniatureSurface[]> {
  for (const face of profile.keepFaces ?? [])
    if (!Number.isInteger(face) || face < 0 || face >= raw.indices.length / 3)
      throw Error(`Invalid attachment face index ${face}`);
  if (
    (profile.keepFaces?.size || profile.boardParts || profile.repairs) &&
    (profile.baseTriangles !== undefined ||
      profile.baseTop !== undefined ||
      profile.plinthTop !== undefined)
  )
    throw Error('Cannot preserve source parts across a base treatment');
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
  const { indices, baseTriangles } = reduceSculpture(
    raw,
    input,
    profile,
    targetTriangles,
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
    profile.vertexFinishes?.(raw, remap),
  );
}
