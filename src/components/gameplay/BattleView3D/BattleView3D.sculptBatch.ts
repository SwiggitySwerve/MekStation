/**
 * Orbit sculpt batch: every placed sculpt merged into one buffer per
 * material bucket plus one contact-shadow buffer, and the choice of which
 * tokens draw as sculpts. Pure and three-free.
 *
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */

import type { IMechPart } from '../tabletop/mechKit';
import type { IMechPose } from '../tabletop/mechMeshGround';
import type { IToken3D } from './battleView3d.model';
import type { ISculptLocalMesh } from './BattleView3D.sculptGeometry';

import { MechPartMaterial } from '../tabletop/mechKit';
import {
  bucketRecord,
  poseKey,
  SculptBucket,
} from './BattleView3D.sculptGeometry';

/** Linear working-space RGB, as three stores vertex colours. */
export type SculptRgb = readonly [number, number, number];

export interface ISculptPlacement {
  readonly unitId: string;
  /** Hex centre on the terrain top, Orbit units. */
  readonly origin: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly mesh: ISculptLocalMesh;
  readonly colour: (material: MechPartMaterial) => SculptRgb;
}

export interface ISculptBucketBatch {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colours: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
}

export interface ISculptShadowBatch {
  readonly positions: Float32Array;
  /** RGBA; black with alpha falling off to zero at the rim. */
  readonly colours: Float32Array;
  readonly vertexCount: number;
}

export interface ISculptBatch {
  readonly buckets: Readonly<Record<SculptBucket, ISculptBucketBatch>>;
  readonly shadow: ISculptShadowBatch;
}

/** Height of the contact shadow above the hex top, against z-fighting. */
export const SCULPT_SHADOW_LIFT = 0.006;
const SHADOW_SEGMENTS = 20;
/** Alpha at the centre, at the inner ring, and the inner ring's radius. */
const SHADOW_CENTRE_ALPHA = 0.42;
const SHADOW_CORE_ALPHA = 0.26;
const SHADOW_CORE = 0.55;
/** Triangles per shadow: the inner fan plus the fading outer band. */
const SHADOW_VERTICES = SHADOW_SEGMENTS * 3 * 3;

function batchBucket(
  placements: readonly ISculptPlacement[],
  bucket: SculptBucket,
): ISculptBucketBatch {
  let floats = 0;
  let indexCount = 0;
  for (const p of placements) {
    floats += p.mesh.buckets[bucket].positions.length;
    indexCount += p.mesh.buckets[bucket].indices.length;
  }
  const positions = new Float32Array(floats);
  const normals = new Float32Array(floats);
  const colours = new Float32Array(floats);
  const indices = new Uint32Array(indexCount);
  let at = 0;
  let ix = 0;
  for (const { origin, mesh, colour } of placements) {
    const local = mesh.buckets[bucket];
    normals.set(local.normals, at);
    for (let i = 0; i < local.positions.length; i += 3) {
      positions[at + i] = local.positions[i]! + origin.x;
      positions[at + i + 1] = local.positions[i + 1]! + origin.y;
      positions[at + i + 2] = local.positions[i + 2]! + origin.z;
    }
    const base = at / 3;
    for (let i = 0; i < local.indices.length; i++) {
      indices[ix + i] = base + local.indices[i]!;
    }
    let c = at;
    for (const run of local.runs) {
      const [r, g, b] = colour(run.material);
      for (let v = 0; v < run.vertexCount; v++, c += 3) {
        colours[c] = r;
        colours[c + 1] = g;
        colours[c + 2] = b;
      }
    }
    at += local.positions.length;
    ix += local.indices.length;
  }
  return { positions, normals, colours, indices, vertexCount: floats / 3 };
}

function batchShadow(
  placements: readonly ISculptPlacement[],
): ISculptShadowBatch {
  const drawn = placements.filter((p) => p.mesh.footprint.rx > 0);
  const vertexCount = drawn.length * SHADOW_VERTICES;
  const positions = new Float32Array(vertexCount * 3);
  const colours = new Float32Array(vertexCount * 4);
  let v = 0;
  const put = (x: number, y: number, z: number, alpha: number): void => {
    positions[v * 3] = x;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = z;
    colours[v * 4 + 3] = alpha;
    v += 1;
  };
  for (const { origin, mesh } of drawn) {
    const { cx, cz, rx, rz } = mesh.footprint;
    const x0 = origin.x + cx;
    const z0 = origin.z + cz;
    const y = origin.y + SCULPT_SHADOW_LIFT;
    const at = (k: number, scale: number): [number, number] => {
      const a = (k / SHADOW_SEGMENTS) * Math.PI * 2;
      return [x0 + Math.cos(a) * rx * scale, z0 + Math.sin(a) * rz * scale];
    };
    for (let k = 0; k < SHADOW_SEGMENTS; k++) {
      const [ix0, iz0] = at(k, SHADOW_CORE);
      const [ix1, iz1] = at(k + 1, SHADOW_CORE);
      const [ox0, oz0] = at(k, 1);
      const [ox1, oz1] = at(k + 1, 1);
      // Wound counter-clockwise seen from above (+y): centre, k + 1, k.
      put(x0, y, z0, SHADOW_CENTRE_ALPHA);
      put(ix1, y, iz1, SHADOW_CORE_ALPHA);
      put(ix0, y, iz0, SHADOW_CORE_ALPHA);
      put(ix0, y, iz0, SHADOW_CORE_ALPHA);
      put(ix1, y, iz1, SHADOW_CORE_ALPHA);
      put(ox1, y, oz1, 0);
      put(ix0, y, iz0, SHADOW_CORE_ALPHA);
      put(ox1, y, oz1, 0);
      put(ox0, y, oz0, 0);
    }
  }
  return { positions, colours, vertexCount };
}

/** Every placed sculpt in one buffer per bucket, plus one shadow buffer. */
export function mergeSculpts(
  placements: readonly ISculptPlacement[],
): ISculptBatch {
  return {
    buckets: bucketRecord((b) => batchBucket(placements, b)),
    shadow: batchShadow(placements),
  };
}

// ---------------------------------------------------------------- selection

/** What a sculpt needs from a battle miniature (`IBattleMiniature`). */
export interface ISculptSource {
  readonly parts: readonly IMechPart[];
  readonly pose: IMechPose;
  readonly palette: Readonly<Record<MechPartMaterial, string>>;
}

export interface ISculptedToken<M> {
  readonly token: IToken3D;
  readonly miniature: M;
}

/**
 * Tokens drawn as fitted sculpts: visible mechs (not withheld contacts or
 * dimmed fog markers) with a miniature for their unit id. Every other token
 * keeps its procedural shape.
 */
export function selectSculptedTokens<M>(
  tokens: readonly IToken3D[],
  miniatures: ReadonlyMap<string, M>,
): ReadonlyMap<string, ISculptedToken<M>> {
  const sculpted = new Map<string, ISculptedToken<M>>();
  for (const token of tokens) {
    if (token.shape !== 'mech' || token.dimmed) continue;
    const miniature = miniatures.get(token.unitId);
    if (miniature) sculpted.set(token.unitId, { token, miniature });
  }
  return sculpted;
}

function samePalette(
  a: ISculptSource['palette'],
  b: ISculptSource['palette'],
): boolean {
  if (a === b) return true;
  for (const material of Object.values(MechPartMaterial)) {
    if (a[material] !== b[material]) return false;
  }
  return true;
}

/**
 * True when two selections draw identical sculpt buffers: same units on the
 * same hex tops with the same parts list, pose and paint. Selection, target
 * and ring changes leave the buffers alone.
 */
export function sameSculptedTokens<M extends ISculptSource>(
  a: ReadonlyMap<string, ISculptedToken<M>>,
  b: ReadonlyMap<string, ISculptedToken<M>>,
): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [unitId, left] of a) {
    const right = b.get(unitId);
    if (!right) return false;
    const [l, r] = [left.token, right.token];
    if (
      l.world.x !== r.world.x ||
      l.world.z !== r.world.z ||
      l.baseY !== r.baseY ||
      left.miniature.parts !== right.miniature.parts ||
      poseKey(left.miniature.pose) !== poseKey(right.miniature.pose) ||
      !samePalette(left.miniature.palette, right.miniature.palette)
    ) {
      return false;
    }
  }
  return true;
}
