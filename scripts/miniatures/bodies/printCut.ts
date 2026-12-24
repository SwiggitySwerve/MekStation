/**
 * What a body built on a downloaded print does to it: stand it up, find its
 * shells, cut them at planes, take out slivers and close the gaps in them.
 */
import { liveEdges } from '@/components/gameplay/miniatureHierarchy/clipEdgeSplits';

import { uprightDegrees, type IModelTreatment } from '../convert';
import { trimProtrusion } from '../mounts/trim';
import { TrimMode } from '../mounts/trimTypes';
import { bounds, shells, weldCorners, type IShell } from './measure';
import {
  add,
  dot,
  fromIndexed,
  lerp,
  mapVertices,
  mul,
  storedPoint,
  sub,
  toIndexed,
  unit,
  weldKey,
  type Mesh,
  type Triangle,
  type Vec3,
} from './mesh';
import { place } from './solids';
import { encodeStl, readTriangles } from './stlFile';

/** The print turned to face +Y, scaled to 100 tall, centred over its middle
 * with its feet on z 0. `forward` is the way it faces in its file, as in the
 * source row. Corners are rounded as a written file holds them, so that they
 * stay equal to those of a piece that is cut and rounded later. */
export function upright(
  print: Mesh,
  forward: IModelTreatment['forward'],
): Mesh {
  const turned = place(print, { rot: [0, 0, uprightDegrees({ forward })] });
  const { lo, hi } = bounds(turned);
  const scale = 100 / (hi[2] - lo[2]);
  const [cx, cy] = lerp(lo, hi, 0.5);
  return mapVertices(turned, (p) =>
    storedPoint(mul(sub(p, [cx, cy, lo[2]]), scale)),
  );
}

export interface IShellPicker {
  /** The one shell that passes the test. Each can be taken once. */
  readonly take: (name: string, test: (shell: IShell) => boolean) => Mesh;
  /** As many shells as there are names, for names that differ only by place:
   * the one with the lowest `rank` gets the first name. No two may rank alike. */
  readonly takeRow: (
    names: readonly string[],
    test: (shell: IShell) => boolean,
    rank: (shell: IShell) => number,
  ) => Mesh[];
  /** The shells nobody has taken. */
  readonly rest: () => Mesh[];
}

/** The artist's shells, told apart by where they are and never by their order,
 * which says nothing. */
export function pickShells(chassis: string, print: Mesh): IShellPicker {
  const left = new Set(shells(print));
  const takeRow: IShellPicker['takeRow'] = (names, test, rank) => {
    const found = [...left].filter(test).sort((a, b) => rank(a) - rank(b));
    if (found.length !== names.length)
      throw Error(
        `${chassis} print: ${found.length} shells look like the ${names.join(', ')}`,
      );
    // Also when a rank is not a number.
    if (found.some((s, i) => i > 0 && !(rank(found[i - 1]) < rank(s))))
      throw Error(`${chassis} print: no telling apart the ${names.join(', ')}`);
    for (const shell of found) left.delete(shell);
    return found.map(({ mesh }) => mesh);
  };
  return {
    take: (name, test) => takeRow([name], test, () => 0)[0],
    takeRow,
    rest: () => [...left].map(({ mesh }) => mesh),
  };
}

/** Make corners closer than `distance` one corner and drop the triangles that
 * closes up. A closed mesh stays closed. */
export function mergeNear(mesh: Mesh, distance: number): Mesh {
  const cells = new Map<string, Vec3[]>();
  const nearby = (p: Vec3): Vec3 => {
    const [i, j, k] = p.map((v) => Math.floor(v / distance));
    for (let n = 0; n < 27; n++) {
      const key = `${i + (n % 3) - 1},${j + (Math.floor(n / 3) % 3) - 1},${k + Math.floor(n / 9) - 1}`;
      const found = cells
        .get(key)
        ?.find((q) => Math.hypot(...sub(p, q)) < distance);
      if (found) return found;
    }
    const key = `${i},${j},${k}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
    return p;
  };
  // Corners the file holds as equal must go to the same place, or the mesh
  // would tear.
  const placed = new Map<string, Vec3>();
  const merged = (p: Vec3): Vec3 => {
    const key = weldKey(p);
    const known = placed.get(key);
    if (known) return known;
    const found = nearby(p);
    placed.set(key, found);
    return found;
  };
  return mapVertices(mesh, merged).filter(
    ([a, b, c]) => a !== b && b !== c && c !== a,
  );
}

/** A cut: a point on the plane, and the side that goes. */
export type Cut = readonly [point: Vec3, normal: Vec3];

/** The plane of all points p with normal . p = offset, as a cut. */
export const planeCut = (normal: Vec3, offset: number): Cut => [
  mul(normal, offset / dot(normal, normal)),
  normal,
];

/** Cut away everything on the side of the plane `normal` points to, with the
 * pipeline's planar trim, and close the cut. A corner within `tolerance` of the
 * plane counts as on it; the trim's own default applies without one. */
export function keepBehind(
  mesh: Mesh,
  point: Vec3,
  normal: Vec3,
  tolerance?: number,
): Mesh {
  const far = 1e4;
  return fromIndexed(
    trimProtrusion(
      {
        ...toIndexed(mesh),
        shells: [{ id: 0, triangles: mesh.map((_, i) => i) }],
      },
      {
        shell: 0,
        plane: { point, normal },
        box: { lo: [-far, -far, -far], hi: [far, far, far] },
        mode: TrimMode.Remove,
        tolerance,
      },
    ),
  );
}

/** Where the edges of a triangle cross the plane normal . p = offset: two
 * points, or none. */
export function crossings(t: Triangle, normal: Vec3, offset: number): Vec3[] {
  const over = t.map((p) => dot(normal, p) - offset);
  return t.flatMap((p, i) => {
    const j = (i + 1) % 3;
    return over[i] < 0 === over[j] < 0
      ? []
      : [lerp(p, t[j], over[i] / (over[i] - over[j]))];
  });
}

/** The middle of a mesh's outline in the plane normal . p = offset, and the
 * outline's length. */
function outlineAt(
  mesh: Mesh,
  normal: Vec3,
  offset: number,
): { readonly middle: Vec3; readonly length: number } {
  let middle: Vec3 = [0, 0, 0];
  let length = 0;
  for (const t of mesh) {
    const [a, b] = crossings(t, normal, offset);
    if (!a) continue;
    const own = Math.hypot(...sub(a, b));
    middle = add(middle, mul(lerp(a, b, 0.5), own));
    length += own;
  }
  return { middle: mul(middle, 1 / length), length };
}

export interface ITubeEnd {
  /** Along the tube, out of its end. */
  readonly axis: Vec3;
  /** On the axis, level with the corner that reaches farthest. */
  readonly tip: Vec3;
}

/** Where a tube of the artist's ends, measured on its shell. The axis runs
 * through the middles of its outline at two depths below the tip; between them
 * the tube must be straight and even. `toward` is roughly the way it points. */
export function tubeEnd(
  name: string,
  mesh: Mesh,
  toward: Vec3,
  depths: readonly [number, number],
): ITubeEnd {
  let axis = unit(toward);
  // The planes follow the axis, and the axis the planes.
  for (let n = 0; n < 40; n++) {
    const reach = mesh.flat().reduce((r, p) => Math.max(r, dot(axis, p)), -1e9);
    const [near, deep] = depths.map((d) => outlineAt(mesh, axis, reach - d));
    const next = unit(sub(near.middle, deep.middle));
    const turn = Math.hypot(...sub(next, axis));
    if (turn < 1e-9 && Math.abs(near.length / deep.length - 1) < 0.1)
      return {
        axis,
        tip: add(near.middle, mul(axis, depths[0])),
      };
    // Not a number once a plane misses the shell.
    if (!(turn < 2)) break;
    axis = next;
  }
  throw Error(`the ${name} has no straight end to measure an axis on`);
}

/** Off a slit's own line, so that its cap still has some area. */
const OFF_LINE: Vec3 = [0.004, 0.0031, 0.0047];

/** Close every gap with a fan from its middle. Takes the mesh as its file has
 * it: rounding joins some corners, and may close or open a gap. */
export function closeGaps(mesh: Mesh): Mesh {
  const faces = readTriangles(encodeStl(mesh).bytes);
  const { points, indices } = weldCorners(faces);
  // Edges without a partner running the other way.
  const { edges } = liveEdges(
    faces.flatMap((_, i) => {
      const [a, b, c] = indices.slice(3 * i, 3 * i + 3);
      return [[a, b] as const, [b, c] as const, [c, a] as const];
    }),
    { preserveMultiplicity: true },
  );
  const next = new Map<number, number[]>();
  for (const [a, b] of edges) next.set(a, [...(next.get(a) ?? []), b]);
  const caps: Mesh = [];
  const cap = (loop: readonly number[]): void => {
    const ring = loop.map((id) => points[id]);
    const middle = add(
      mul(
        ring.reduce((sum, p) => add(sum, p)),
        1 / ring.length,
      ),
      OFF_LINE,
    );
    ring.forEach((p, i) => caps.push([ring[(i + 1) % ring.length], p, middle]));
  };
  for (const [start, ends] of next)
    for (let end = ends.pop(); end !== undefined; end = ends.pop()) {
      // As many gap edges leave a corner as arrive, so each walk comes home.
      // Where it meets a corner twice, each ring gets a cap of its own.
      const path = [start];
      for (let at = end; at !== start; at = next.get(at)!.pop()!) {
        const met = path.indexOf(at);
        if (met >= 0) cap(path.splice(met));
        path.push(at);
      }
      cap(path);
    }
  return [...faces, ...caps];
}
