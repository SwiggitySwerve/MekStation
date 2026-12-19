/**
 * Orbit sculpt geometry: one fitted Tabletop miniature as indexed triangles
 * in Orbit space, split by material bucket and cached per parts list and
 * pose. Pure and three-free; `BattleView3D.sculptBatch` merges units and
 * `BattleView3D.sculpts` uploads the buffers.
 *
 * Geometry comes from the shared Tabletop ground pass (`placeOnGround` with
 * `projectTabletopVertex`, which applies part tilt, posture, heading and
 * twist) and its rounded surfaces (`roundedSurfaces`). This module only
 * relabels the axes (ground x east, y south, z up -> Orbit x, y up, z
 * south), scales Tabletop world units to Orbit units, reverses the triangle
 * order the relabelling mirrors, and offsets each unit onto its hex top.
 *
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */

import { projectTabletopVertex } from '../HexMapDisplay/tabletopProjection';
import { MechPartMaterial, type IMechPart } from '../tabletop/mechKit';
import { placeOnGround, type IMechPose } from '../tabletop/mechMeshGround';
import { roundedSurfaces } from '../tabletop/miniatureRendering/roundedSurface';

/** Tabletop world units per Orbit unit (both measure a hex centre-to-vertex). */
export const TABLETOP_UNITS_PER_ORBIT = 40;

/** One draw call each, whatever the unit count. */
export enum SculptBucket {
  /** Armour, trim and helmet: satin painted plates. */
  Painted = 'painted',
  /** Frame and weapons: darker, glossier metal. */
  Metal = 'metal',
  /** Cockpit visor and glint: unlit, so the cockpit reads as lit glass. */
  Glow = 'glow',
}

export const SCULPT_BUCKETS: readonly SculptBucket[] = [
  SculptBucket.Painted,
  SculptBucket.Metal,
  SculptBucket.Glow,
];

const BUCKET_BY_MATERIAL: Readonly<Record<MechPartMaterial, SculptBucket>> = {
  [MechPartMaterial.Armor]: SculptBucket.Painted,
  [MechPartMaterial.Trim]: SculptBucket.Painted,
  [MechPartMaterial.Helmet]: SculptBucket.Painted,
  [MechPartMaterial.Frame]: SculptBucket.Metal,
  [MechPartMaterial.Weapon]: SculptBucket.Metal,
  [MechPartMaterial.Eye]: SculptBucket.Glow,
  [MechPartMaterial.Glint]: SculptBucket.Glow,
};

export function sculptBucketFor(material: MechPartMaterial): SculptBucket {
  return BUCKET_BY_MATERIAL[material];
}

/** Consecutive vertices of one part, painted in one palette material. */
export interface ISculptRun {
  readonly material: MechPartMaterial;
  readonly vertexCount: number;
}

export interface ISculptBucketMesh {
  /** Orbit units, relative to the unit's hex top. */
  readonly positions: Float32Array;
  /** Outward unit normal per vertex. */
  readonly normals: Float32Array;
  /** Counter-clockwise about the outward side in Orbit space. */
  readonly indices: Uint32Array;
  readonly runs: readonly ISculptRun[];
}

/** Contact-shadow ellipse under the feet, relative to the hex centre. */
export interface ISculptFootprint {
  readonly cx: number;
  readonly cz: number;
  readonly rx: number;
  readonly rz: number;
}

export interface ISculptLocalMesh {
  readonly buckets: Readonly<Record<SculptBucket, ISculptBucketMesh>>;
  readonly footprint: ISculptFootprint;
  /** Highest vertex above the hex top, Orbit units. */
  readonly top: number;
}

/** Share of the figure's height counted as feet for the contact shadow. */
const FOOT_BAND = 0.25;
const FOOTPRINT_PAD = 1.3;
const FOOTPRINT_MIN_RADIUS = 0.12;

/** One value per bucket, in `SCULPT_BUCKETS` order. */
export function bucketRecord<T>(
  make: (bucket: SculptBucket) => T,
): Record<SculptBucket, T> {
  return {
    [SculptBucket.Painted]: make(SculptBucket.Painted),
    [SculptBucket.Metal]: make(SculptBucket.Metal),
    [SculptBucket.Glow]: make(SculptBucket.Glow),
  };
}

interface ISurfaceSlice {
  readonly material: MechPartMaterial;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * One bucket's surfaces in Orbit space. Ground [x, y, z] maps to Orbit
 * [x, z, y]; the swap mirrors handedness, so each triangle (i, j, k) that is
 * counter-clockwise from outside in ground space becomes (i, k, j).
 */
function toOrbitBucket(slices: readonly ISurfaceSlice[]): ISculptBucketMesh {
  let floats = 0;
  let indexCount = 0;
  for (const s of slices) {
    floats += s.positions.length;
    indexCount += s.indices.length;
  }
  const positions = new Float32Array(floats);
  const normals = new Float32Array(floats);
  const indices = new Uint32Array(indexCount);
  const runs: ISculptRun[] = [];
  let at = 0;
  let ix = 0;
  for (const s of slices) {
    const base = at / 3;
    for (let i = 0; i < s.positions.length; i += 3) {
      positions[at + i] = s.positions[i]! / TABLETOP_UNITS_PER_ORBIT;
      positions[at + i + 1] = s.positions[i + 2]! / TABLETOP_UNITS_PER_ORBIT;
      positions[at + i + 2] = s.positions[i + 1]! / TABLETOP_UNITS_PER_ORBIT;
      normals[at + i] = s.normals[i]!;
      normals[at + i + 1] = s.normals[i + 2]!;
      normals[at + i + 2] = s.normals[i + 1]!;
    }
    for (let t = 0; t < s.indices.length; t += 3) {
      indices[ix + t] = base + s.indices[t]!;
      indices[ix + t + 1] = base + s.indices[t + 2]!;
      indices[ix + t + 2] = base + s.indices[t + 1]!;
    }
    runs.push({ material: s.material, vertexCount: s.positions.length / 3 });
    at += s.positions.length;
    ix += s.indices.length;
  }
  return { positions, normals, indices, runs };
}

/** Rounded Orbit surfaces for one fitted sculpt in one pose. */
export function buildSculptLocalMesh(
  parts: readonly IMechPart[],
  pose: IMechPose,
): ISculptLocalMesh {
  const ground = placeOnGround(parts, pose, projectTabletopVertex);
  const slices = bucketRecord<ISurfaceSlice[]>(() => []);
  for (const surface of roundedSurfaces(ground, false)) {
    if (surface.indices.length === 0) continue;
    slices[sculptBucketFor(surface.part.material)].push({
      material: surface.part.material,
      positions: surface.positions,
      normals: surface.normals,
      indices: surface.indices,
    });
  }
  const buckets = bucketRecord((b) => toOrbitBucket(slices[b]));
  let minY = Infinity;
  let top = 0;
  for (const b of SCULPT_BUCKETS) {
    const p = buckets[b].positions;
    for (let i = 1; i < p.length; i += 3) {
      minY = Math.min(minY, p[i]!);
      top = Math.max(top, p[i]!);
    }
  }
  return { buckets, footprint: footprintOf(buckets, minY, top), top };
}

function footprintOf(
  buckets: Readonly<Record<SculptBucket, ISculptBucketMesh>>,
  minY: number,
  top: number,
): ISculptFootprint {
  const band = minY + FOOT_BAND * Math.max(0, top - minY);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of SCULPT_BUCKETS) {
    const p = buckets[b].positions;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1]! > band) continue;
      minX = Math.min(minX, p[i]!);
      maxX = Math.max(maxX, p[i]!);
      minZ = Math.min(minZ, p[i + 2]!);
      maxZ = Math.max(maxZ, p[i + 2]!);
    }
  }
  if (minX > maxX) return { cx: 0, cz: 0, rx: 0, rz: 0 };
  const radius = (lo: number, hi: number): number =>
    Math.max(FOOTPRINT_MIN_RADIUS, ((hi - lo) / 2) * FOOTPRINT_PAD);
  return {
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
    rx: radius(minX, maxX),
    rz: radius(minZ, maxZ),
  };
}

// ---------------------------------------------------------------- cache

/** Pose variants kept per parts list (headings x twists x postures seen). */
const POSE_CACHE_LIMIT = 24;
const localMeshCache = new WeakMap<
  readonly IMechPart[],
  Map<string, ISculptLocalMesh>
>();

/** Pose identity for caching: heading, twist and posture. */
export function poseKey(pose: IMechPose): string {
  return `${pose.headingSteps}|${pose.twistSteps}|${pose.posture}`;
}

/**
 * `buildSculptLocalMesh`, memoised on the parts list identity and the pose
 * values. A parts list that is dropped releases its meshes with it.
 */
export function sculptLocalMesh(
  parts: readonly IMechPart[],
  pose: IMechPose,
): ISculptLocalMesh {
  let byPose = localMeshCache.get(parts);
  if (!byPose) {
    byPose = new Map();
    localMeshCache.set(parts, byPose);
  }
  const key = poseKey(pose);
  const cached = byPose.get(key);
  if (cached) return cached;
  const mesh = buildSculptLocalMesh(parts, pose);
  if (byPose.size >= POSE_CACHE_LIMIT) {
    const oldest = byPose.keys().next().value;
    if (oldest !== undefined) byPose.delete(oldest);
  }
  byPose.set(key, mesh);
  return mesh;
}
