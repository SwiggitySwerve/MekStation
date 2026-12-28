/**
 * Made-up shapes for the tests of bodies modelled in code, and prints put
 * together from them: the artists' files are not in the repository.
 */
import { isDeepStrictEqual } from 'node:util';

import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import { shells } from '../bodies/measure';
import { type IPart, type Mesh, type Vec3 } from '../bodies/mesh';
import { hull, place } from '../bodies/solids';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { uprightDegrees, type IModelTreatment } from '../convert';

/** A sharp-edged cube of side 2 centred on the origin. */
export const cube = (): Mesh => {
  const c = [-1, 1];
  return hull(
    c.flatMap((x) => c.flatMap((y) => c.map((z): Vec3 => [x, y, z]))),
  );
};

/** A box with each face a grid of `squares(side)` along each of its sides, for
 * a stand-in with as many corners as an artist's shell. */
export function gridBox(
  lo: Vec3,
  hi: Vec3,
  squares: (side: number) => number,
): Mesh {
  const out: Mesh = [];
  const n = lo.map((v, axis) => squares(hi[axis] - v));
  for (let axis = 0; axis < 3; axis++)
    for (const top of [false, true]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const at = (i: number, j: number): Vec3 => {
        const p: [number, number, number] = [0, 0, 0];
        p[axis] = top ? hi[axis] : lo[axis];
        p[u] = lo[u] + ((hi[u] - lo[u]) * i) / n[u];
        p[v] = lo[v] + ((hi[v] - lo[v]) * j) / n[v];
        return p;
      };
      for (let i = 0; i < n[u]; i++)
        for (let j = 0; j < n[v]; j++) {
          const [a, b, c, d] = [
            at(i, j),
            at(i + 1, j),
            at(i + 1, j + 1),
            at(i, j + 1),
          ];
          if (top) out.push([a, b, c], [a, c, d]);
          else out.push([a, c, b], [a, d, c]);
        }
    }
  return out;
}

/** An upright mesh as a download arrives: facing `forward`, in a size and at a
 * place of its own. */
export const asDownload = (
  mesh: Mesh,
  forward: IModelTreatment['forward'],
): Mesh =>
  place(mesh, {
    rot: [0, 0, -uprightDegrees({ forward })],
    scale: 2,
    at: [4, -3, 5],
  });

/** The mesh as the gallery reads it from its file. */
export const written = (mesh: Mesh): Mesh =>
  readTriangles(encodeStl(mesh).bytes);

/** Names of the WEAPON- parts that are one shell of their own in the file of
 * the whole body, where the names are gone: only those can be lifted out. */
export function separateWeapons(parts: readonly IPart[]): string[] {
  const inFile = (mesh: Mesh): Mesh[] =>
    shells(written(mesh)).map((shell) => shell.mesh);
  const body = inFile(parts.flatMap(({ mesh }) => mesh));
  return parts
    .filter(({ name, mesh }) => {
      if (!name.startsWith('WEAPON-')) return false;
      const own = inFile(mesh);
      return (
        own.length === 1 &&
        body.some((shell) => isDeepStrictEqual(shell, own[0]))
      );
    })
    .map(({ name }) => name)
    .sort();
}

/** The vertices of the upper body which `include` accepts. */
export function upperVertices(
  body: readonly { group: MechPartGroup; positions: ArrayLike<number> }[],
  include: (x: number, y: number, z: number) => boolean,
): number {
  let n = 0;
  for (const { group, positions: p } of body)
    if (group === MechPartGroup.Upper)
      for (let i = 0; i < p.length; i += 3)
        if (include(p[i], p[i + 1], p[i + 2])) n++;
  return n;
}

/** The indexed vertices of the upper body which `inside` accepts, each once. */
export function upperCorners(
  body: readonly {
    group: MechPartGroup;
    positions: ArrayLike<number>;
    indices: ArrayLike<number>;
  }[],
  inside: (x: number, y: number, z: number) => boolean,
): Set<string> {
  const found = new Set<string>();
  for (const { group, positions: p, indices } of body) {
    if (group !== MechPartGroup.Upper) continue;
    for (let n = 0; n < indices.length; n++) {
      const i = indices[n];
      const x = p[3 * i],
        y = p[3 * i + 1],
        z = p[3 * i + 2];
      if (inside(x, y, z)) found.add([x, y, z].join(','));
    }
  }
  return found;
}
