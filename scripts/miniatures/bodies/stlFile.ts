/**
 * Binary STL output of a modelled mesh. Reading belongs to ../stl, which
 * welds vertices; readTriangles only turns its result back into a mesh.
 */
import { Vector3 } from 'three';

import { hash } from '../preview';
import { readStl } from '../stl';
import { stored, weldKey, type Mesh, type Vec3 } from './mesh';

export interface IStlFile {
  readonly bytes: Buffer;
  readonly triangles: number;
  readonly sha256: string;
}

export const isFiniteMesh = (mesh: Mesh): boolean =>
  mesh.every((t) => t.every((p) => p.every(Number.isFinite)));

/** Deterministic bytes. Only a triangle with two equal corners is dropped, as
 * the reader does: a thin one still carries edges its neighbours need. */
export function encodeStl(mesh: Mesh): IStlFile {
  if (!isFiniteMesh(mesh)) throw Error('a coordinate is not a finite number');
  const edges = ([a, b, c]: Mesh[number]): Vector3 =>
    new Vector3(...b)
      .sub(new Vector3(...a))
      .cross(new Vector3(...c).sub(new Vector3(...a)));
  const faces = mesh.filter((t) => new Set(t.map(weldKey)).size === 3);
  const bytes = Buffer.alloc(84 + 50 * faces.length);
  bytes.writeUInt32LE(faces.length, 80);
  faces.forEach((t, i) => {
    let offset = 84 + 50 * i;
    const n = edges(t).normalize();
    for (const v of [[n.x, n.y, n.z], ...t])
      for (const c of v) {
        bytes.writeFloatLE(stored(c), offset);
        offset += 4;
      }
  });
  return { bytes, triangles: faces.length, sha256: hash(bytes) };
}

/** The triangles of a downloaded print, for bodies built from one. */
export function readTriangles(bytes: Uint8Array): Mesh {
  const { positions, indices } = readStl(bytes);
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
