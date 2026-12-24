/**
 * Mesh types and vector arithmetic for miniature bodies modelled in code.
 * Frame: +X the unit's right, +Y front, +Z up. A whole body is 100 tall with its
 * feet on z 0. A mesh is a list of triangles and meshes combine by
 * concatenation. A part is made of closed shells; shells that share a corner
 * become one shell in the written file.
 * The vector arithmetic belongs to other modules and is re-exported here.
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { pointKey } from '@/components/gameplay/miniatureHierarchy/clipEdgeSplits';
import { mul } from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';

import { lerp } from '../paintRegions';

export { cross, dot } from '@/components/gameplay/miniatureHierarchy/frames';
export {
  add,
  mul,
  sub,
} from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';
export { lerp } from '../paintRegions';

export type Vec3 = FrameVec3;
export type Point2 = [number, number];
export type Triangle = [Vec3, Vec3, Vec3];
export type Mesh = Triangle[];

export interface IPart {
  readonly name: string;
  readonly mesh: Mesh;
}

export type AddPart = (name: string, mesh: Mesh) => void;

export const unit = (a: Vec3): Vec3 => mul(a, 1 / Math.hypot(...a));

export const mapVertices = (mesh: Mesh, move: (p: Vec3) => Vec3): Mesh =>
  mesh.map(([a, b, c]) => [move(a), move(b), move(c)]);
/** Reverse the winding, which turns a shell inside out. */
export const flip = (mesh: Mesh): Mesh => mesh.map(([a, b, c]) => [a, c, b]);

/** A coordinate as a written STL holds it: rounded to 1e-5, as a 32-bit float. */
export const stored = (v: number): number =>
  Math.fround(Math.round(v * 1e5) / 1e5);

/** Two points are one vertex when their stored coordinates are equal: the
 * gallery's STL reader joins on nothing looser. */
export const weldKey = ([x, y, z]: Vec3): string =>
  pointKey(stored(x), stored(y), stored(z));

/** Collects named parts in the order they are added. */
export function partList(): { parts: IPart[]; part: AddPart } {
  const parts: IPart[] = [];
  return { parts, part: (name, mesh) => void parts.push({ name, mesh }) };
}

/** The point where the line from a to b passes height z. */
export const along = (a: Vec3, b: Vec3, z: number): Vec3 =>
  lerp(a, b, (z - a[2]) / (b[2] - a[2]));
