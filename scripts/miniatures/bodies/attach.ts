/**
 * Nothing floats: shells hold together when they cross, touch or one sits
 * inside another. Bare contact, with no overlap, counts as attached. A
 * printable body is one such group.
 *
 * Crossing is tested here, not with meshTree and crosses of ../mounts/checks:
 * importing that module loads the unit loader, the equipment registry and the
 * pack manifest (818 local modules, about 6 s), and it has no point-inside
 * test, which enclosed shells need. The test of an edge is the gallery's.
 */
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

import { rayHits } from '../gallery/rayHits';
import {
  bounds,
  shells,
  windingAt,
  type IBounds,
  type IShell,
} from './measure';
import { mapVertices, stored, sub, type Mesh, type Vec3 } from './mesh';

/** Triangles in the form the gallery's ray test reads. */
const surface = (mesh: Mesh): Parameters<typeof rayHits>[0] => [
  {
    group: MechPartGroup.Upper,
    material: MechPartMaterial.Armor,
    positions: Float32Array.from(mesh.flat(2)),
    normals: new Float32Array(),
    indices: Uint32Array.from({ length: 3 * mesh.length }, (_, i) => i),
  },
];

const boundsMeet = (a: IBounds, b: IBounds): boolean =>
  [0, 1, 2].every((j) => a.lo[j] <= b.hi[j] && b.lo[j] <= a.hi[j]);

/** An edge of one shell passes through a face of the other. An edge that only
 * starts on a face is met by the neighbour that ends there, whose length may
 * come out a rounding error past 1. */
function crosses(a: IShell, b: IShell): boolean {
  const faces = surface(b.mesh.filter((face) => boundsMeet(bounds([face]), a)));
  return a.mesh.some((t) =>
    [0, 1, 2].some((i) => {
      const from = t[i];
      const to = t[(i + 1) % 3];
      return (
        boundsMeet(bounds([[from, to, to]]), b) &&
        rayHits(faces, from, sub(to, from)).some((k) => k < 1 + 1e-9)
      );
    }),
  );
}

/** Tests points against one closed shell, set up once for many points. */
export function insideOf(shell: Mesh): (p: Vec3) => boolean {
  const winding = windingAt(shell);
  return (p) => winding(p) !== 0;
}

/** Groups of shells that hold together, the group with the most shells first.
 * Coordinates are compared as the file stores them: a face that rests on
 * another often differs from it by a rounding error before that. */
export function attachedGroups(mesh: Mesh): IShell[][] {
  const all = shells(
    mapVertices(mesh, ([x, y, z]) => [stored(x), stored(y), stored(z)]),
  );
  const parent = all.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (find(i) === find(j) || !boundsMeet(a, b)) continue;
      if (
        crosses(a, b) ||
        crosses(b, a) ||
        insideOf(b.mesh)(a.mesh[0][0]) ||
        insideOf(a.mesh)(b.mesh[0][0])
      )
        parent[find(i)] = find(j);
    }
  const groups = new Map<number, IShell[]>();
  all.forEach((shell, i) => {
    const group = groups.get(find(i));
    if (group) group.push(shell);
    else groups.set(find(i), [shell]);
  });
  return [...groups.values()].sort((a, b) => b.length - a.length);
}
