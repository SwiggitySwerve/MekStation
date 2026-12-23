/**
 * A converted GLB separates paint and shading islands. Weld exact coordinates
 * for connectivity only. Keep each face's original surface and smooth normals
 * when projecting a shell selection or a strict trim back onto the artist mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  groupBounds,
  merge,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { PointWeld } from '@/components/gameplay/miniatureHierarchy/pointWeld';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { ITrimMesh, ITrimResult } from '../mounts/trimTypes';

import { facesKey, memory } from '../meshMemory';
import { enumerateShells, type ISourceShell } from '../mounts/source';
import { StripSupports } from './stripSupports';

export function galleryBounds(surfaces: readonly IMiniatureSurface[]): {
  lower: ReturnType<typeof groupBounds>;
  upper: ReturnType<typeof groupBounds>;
  floor: number;
  height: number;
} {
  const lower = groupBounds(surfaces, G.Lower),
    upper = groupBounds(surfaces, G.Upper);
  const floor = Math.min(lower.lo[2], upper.lo[2]);
  const height = Math.max(lower.hi[2], upper.hi[2]) - floor;
  return { lower, upper, floor, height };
}

/** The turret may carry the torso guns while the cockpit travels with the
 * lower body. Both weapon removal and the head cut use the actual eye group. */
export function galleryEyes(
  surfaces: readonly IMiniatureSurface[],
  group: G,
): {
  readonly eye: ReturnType<typeof groupBounds>;
  readonly lowerEye: ReturnType<typeof groupBounds>;
  readonly headGroup: G;
} {
  const eyes = surfaces.filter((s) => s.material === M.Eye);
  const upperEye = groupBounds(eyes, group);
  const lowerEye = groupBounds(eyes, G.Lower);
  const eye = upperEye.has ? upperEye : lowerEye;
  const headGroup = upperEye.has || !lowerEye.has ? group : G.Lower;
  return { eye, lowerEye, headGroup };
}

export interface IStripMesh extends ITrimMesh {
  readonly group: G;
  readonly shells: readonly ISourceShell[];
  readonly shellByTriangle: Uint32Array;
  readonly materialByTriangle: readonly M[];
  readonly protectedFaces: ReadonlySet<number>;
}

export function stripMesh(
  surfaces: readonly IMiniatureSurface[],
  group: G,
): IStripMesh {
  const own = surfaces.filter((s) => s.group === group);
  return memory.recall('strip:' + group + ':' + facesKey(own), () =>
    weldFaces(own, group),
  );
}

function weldFaces(
  surfaces: readonly IMiniatureSurface[],
  group: G,
): IStripMesh {
  let vertices = 0,
    corners = 0;
  for (const s of surfaces) {
    vertices += s.positions.length / 3;
    corners += s.indices.length;
  }
  const positions = new Float32Array(3 * vertices),
    indices = new Uint32Array(corners);
  const materialByTriangle: M[] = [];
  const weld = new PointWeld(vertices),
    protectedFaces = new Set<number>();
  let corner = 0;
  for (const s of surfaces) {
    const shield =
      s.material === M.Eye || s.material === M.Glint || s.material === M.Helmet;
    const remap = new Uint32Array(s.positions.length / 3);
    for (let v = 0; v < remap.length; v++) {
      const x = s.positions[v * 3],
        y = s.positions[v * 3 + 1],
        z = s.positions[v * 3 + 2];
      const known = weld.size;
      const id = weld.add(x, y, z);
      if (id === known) {
        positions[3 * id] = x;
        positions[3 * id + 1] = y;
        positions[3 * id + 2] = z;
      }
      remap[v] = id;
    }
    for (let i = 0; i < s.indices.length; i += 3) {
      if (shield) protectedFaces.add(corner / 3);
      materialByTriangle.push(s.material);
      indices[corner++] = remap[s.indices[i]];
      indices[corner++] = remap[s.indices[i + 1]];
      indices[corner++] = remap[s.indices[i + 2]];
    }
  }
  const p = positions.slice(0, 3 * weld.size),
    idx = indices;
  const shells = enumerateShells(p, idx);
  const shellByTriangle = new Uint32Array(idx.length / 3);
  for (const shell of shells)
    for (const t of shell.triangles) shellByTriangle[t] = shell.id;
  return {
    group,
    positions: p,
    indices: idx,
    shells,
    shellByTriangle,
    materialByTriangle,
    protectedFaces,
  };
}

const vector = (data: Float32Array, i: number) =>
  new Vector3().fromArray(data, i * 3);

/** Defer all writes until disjoint edits have been checked against one source. */
export class StripEdits {
  private readonly supports: StripSupports;
  private readonly drops = new Set<number>();
  private readonly clips = new Map<number, Vector3[]>();
  private readonly caps: IMiniatureSurface[] = [];

  constructor(private readonly mesh: IStripMesh) {
    this.supports = new StripSupports(mesh);
  }

  remove(triangles: readonly number[]): boolean {
    if (
      !triangles.length ||
      triangles.some(
        (t) => this.drops.has(t) || this.mesh.protectedFaces.has(t),
      ) ||
      !this.supports.accept(triangles)
    )
      return false;
    for (const t of triangles) this.drops.add(t);
    return true;
  }

  closeWells(
    removed: readonly number[],
    patch: IMiniatureSurface,
    support: readonly number[],
  ): boolean {
    if (
      patch.group !== this.mesh.group ||
      !patch.indices.length ||
      support.some((f) => this.drops.has(f)) ||
      !this.remove(removed)
    )
      return false;
    this.caps.push(patch);
    return true;
  }

  trim(result: ITrimResult): boolean {
    return this.trimSide(result, false);
  }

  /** Reuse the original cut, paint, winding and normals on the opposite
   * half. The kernel gives it a separate cap facing back into the hull. */
  static splitPiece(
    mesh: IStripMesh,
    surfaces: readonly IMiniatureSurface[],
    result: ITrimResult,
  ): readonly IMiniatureSurface[] | undefined {
    const edits = new StripEdits(mesh);
    if (result.split === result.origin.length || !edits.trimSide(result, true))
      return;
    return edits.project(surfaces, 'piece');
  }

  private trimSide(result: ITrimResult, piece: boolean): boolean {
    if (
      !result.capTriangles ||
      !this.remove([...result.removed, ...result.clipped])
    )
      return false;
    const clipped = new Set(result.clipped);
    for (const t of clipped) this.clips.set(t, []);
    const positions: number[] = [],
      normals: number[] = [],
      indices: number[] = [];
    const vertices = new Map<number, number>();
    const end = piece ? result.origin.length : result.split;
    const normal = piece
      ? result.axes.normal.map((n) => -n)
      : result.axes.normal;
    for (let i = piece ? result.split : 0; i < end; i++) {
      const t = result.origin[i];
      if (t >= 0 && !clipped.has(t)) continue;
      for (let j = 0; j < 3; j++) {
        const id = result.indices[i * 3 + j];
        if (t >= 0) this.clips.get(t)!.push(vector(result.positions, id));
        else {
          let v = vertices.get(id);
          if (v === undefined) {
            v = vertices.size;
            vertices.set(id, v);
            positions.push(...vector(result.positions, id).toArray());
            normals.push(...normal);
          }
          indices.push(v);
        }
      }
    }
    this.caps.push({
      group: this.mesh.group,
      material: M.Frame,
      positions: Float32Array.from(positions),
      normals: Float32Array.from(normals),
      indices: Uint32Array.from(indices),
    });
    return true;
  }

  apply(surfaces: readonly IMiniatureSurface[]): readonly IMiniatureSurface[] {
    return this.project(surfaces, 'body');
  }

  /** Only original faces already accepted by remove(). The complementary
   * selection never asks to remove protected faces from the retained hull. */
  removed(
    surfaces: readonly IMiniatureSurface[],
  ): readonly IMiniatureSurface[] {
    return this.project(surfaces, 'removed');
  }

  private project(
    surfaces: readonly IMiniatureSurface[],
    side: 'body' | 'removed' | 'piece',
  ): readonly IMiniatureSurface[] {
    const removed = side !== 'body';
    // removed() exposes complete source faces. A split piece gets only
    // the far polygon from each triangle straddling the trim plane.
    const whole = (t: number) =>
      this.drops.has(t) === removed && (side !== 'piece' || !this.clips.has(t));
    if (!this.drops.size) return removed ? [] : surfaces;
    const output: IMiniatureSurface[] = [];
    let offset = 0;
    for (const s of surfaces) {
      if (s.group !== this.mesh.group) {
        if (!removed) output.push(s);
        continue;
      }
      const start = offset;
      offset += s.indices.length / 3;
      let first = start;
      while (first < offset && whole(first)) first++;
      if (first === offset) {
        if (!removed || s.indices.length) output.push(s);
        continue;
      }
      const indices: number[] = [],
        positions: number[] = [],
        normals: number[] = [];
      const mapped = new Int32Array(s.positions.length / 3).fill(-1);
      for (let t = start; t < offset; t++) {
        const i = (t - start) * 3;
        if (whole(t)) {
          for (let j = i; j < i + 3; j++) {
            const v = s.indices[j];
            let id = mapped[v];
            if (id < 0) {
              id = positions.length / 3;
              mapped[v] = id;
              positions.push(
                s.positions[3 * v],
                s.positions[3 * v + 1],
                s.positions[3 * v + 2],
              );
              normals.push(
                s.normals[3 * v],
                s.normals[3 * v + 1],
                s.normals[3 * v + 2],
              );
            }
            indices.push(id);
          }
          continue;
        }
        const clipped = this.clips.get(t);
        if (!clipped) continue;
        const [a, b, c] = s.indices.subarray(i, i + 3);
        const face = new Triangle(
          vector(s.positions, a),
          vector(s.positions, b),
          vector(s.positions, c),
        );
        const na = vector(s.normals, a),
          nb = vector(s.normals, b),
          nc = vector(s.normals, c);
        for (const p of clipped) {
          indices.push(positions.length / 3);
          positions.push(...p.toArray());
          const n = face.getInterpolation(p, na, nb, nc, new Vector3());
          normals.push(
            ...(n && n.lengthSq() > 0 ? n.normalize() : na).toArray(),
          );
        }
      }
      if (indices.length)
        output.push({
          group: s.group,
          material: s.material,
          positions: Float32Array.from(positions),
          normals: Float32Array.from(normals),
          indices: Uint32Array.from(indices),
        });
    }
    // Merge a cap only with its own paint and motion group. Others stay
    // unchanged by reference, including untouched parts of this group.
    if (side === 'removed' || !this.caps.length) return output;
    const materials = new Set(this.caps.map((s) => s.material));
    const affected = output.filter(
      (s) => materials.has(s.material) && s.group === this.mesh.group,
    );
    return [
      ...output.filter((s) => !affected.includes(s)),
      ...merge([...affected, ...this.caps]),
    ];
  }
}
