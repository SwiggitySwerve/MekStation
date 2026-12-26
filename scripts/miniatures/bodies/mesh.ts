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
import { cross } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  mul,
  sub,
} from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';

import type { IIndexedMesh } from '../stl';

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

/** Twice the area of a triangle along the way it faces. */
export const areaVector = ([a, b, c]: Triangle): Vec3 =>
  cross(sub(b, a), sub(c, a));

export const unit = (a: Vec3): Vec3 => mul(a, 1 / Math.hypot(...a));

export const mapVertices = (mesh: Mesh, move: (p: Vec3) => Vec3): Mesh =>
  mesh.map(([a, b, c]) => [move(a), move(b), move(c)]);
/** Reverse the winding, which turns a shell inside out. */
export const flip = (mesh: Mesh): Mesh => mesh.map(([a, b, c]) => [a, c, b]);

/** A coordinate as a written STL holds it: rounded to 1e-5, as a 32-bit float. */
export const stored = (v: number): number =>
  Math.fround(Math.round(v * 1e5) / 1e5);

export const storedPoint = ([x, y, z]: Vec3): Vec3 => [
  stored(x),
  stored(y),
  stored(z),
];

/** Two points are one vertex when their stored coordinates are equal: the
 * gallery's STL reader joins on nothing looser. */
export const weldKey = (p: Vec3): string => pointKey(...storedPoint(p));

/** The arrays the gallery's geometry code works on, one index per corner; equal corners are not joined. */
export const toIndexed = (mesh: Mesh): IIndexedMesh => ({
  positions: Float32Array.from(mesh.flat(2)),
  indices: Uint32Array.from({ length: 3 * mesh.length }, (_, i) => i),
});

export function fromIndexed({ positions, indices }: IIndexedMesh): Mesh {
  const corner = (i: number): Vec3 => [
    positions[3 * indices[i]],
    positions[3 * indices[i] + 1],
    positions[3 * indices[i] + 2],
  ];
  return Array.from({ length: indices.length / 3 }, (_, t) => [
    corner(3 * t),
    corner(3 * t + 1),
    corner(3 * t + 2),
  ]);
}

/** Collects named parts in the order they are added. */
export function partList(): { parts: IPart[]; part: AddPart } {
  const parts: IPart[] = [];
  return { parts, part: (name, mesh) => void parts.push({ name, mesh }) };
}

/** The point where the line from a to b passes height z. */
export const along = (a: Vec3, b: Vec3, z: number): Vec3 =>
  lerp(a, b, (z - a[2]) / (b[2] - a[2]));
