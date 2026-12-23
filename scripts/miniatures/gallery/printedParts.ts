/**
 * Parts which the artist modelled into a print's own casting and which stay on
 * the body: a blade, a drill, a fist. A gun stands in the casting which carries
 * it, so the clearance check does not hold a gun against its body. A printed
 * part is the exception: a gun which runs through one is a collision. No seat
 * of these prints is in such a part.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { connectedVertices } from '../articulation';
import { crosses, meshTree } from '../mounts/checks';
import { stripMesh, type IStripMesh } from './stripMesh';
import { fragmentTree } from './stripShellGeometry';

type Tree = ReturnType<typeof meshTree>;

/** The triangles of the upper casting which make up one printed part. */
interface IPrintedPart {
  readonly key: string;
  readonly find: (mesh: IStripMesh) => readonly number[];
}

/** The shells which lie wholly inside a box in print units. */
export function shellsWithin(
  mesh: IStripMesh,
  { lo, hi }: ISectionCutBounds,
): IStripMesh['shells'] {
  return mesh.shells.filter((s) =>
    s.lo.every((v, i) => v >= lo[i] && s.hi[i] <= hi[i]),
  );
}

/** The part past a plane which reaches farthest along the normal on its own
 * side of the body. The plane is in print units. */
const past = (
  key: string,
  side: -1 | 1,
  normal: FrameVec3,
  depth: number,
): IPrintedPart => ({
  key,
  find: ({ positions, indices }) => {
    const along = (v: number) =>
      positions[3 * v] * normal[0] +
      positions[3 * v + 1] * normal[1] +
      positions[3 * v + 2] * normal[2];
    const ahead = (v: number) => along(v) > depth;
    const root = connectedVertices(positions.length / 3, indices, ahead);
    let tip: number | undefined;
    for (const v of indices)
      if (
        ahead(v) &&
        side * positions[3 * v] > 0 &&
        (tip === undefined || along(v) > along(tip))
      )
        tip = v;
    if (tip === undefined) return [];
    const part = root(tip);
    const triangles: number[] = [];
    for (let i = 0; i < indices.length; i += 3)
      if (
        [0, 1, 2].some(
          (j) => ahead(indices[i + j]) && root(indices[i + j]) === part,
        )
      )
        triangles.push(i / 3);
    return triangles;
  },
});

/** A shaft splayed thirty degrees out from the front, on one side. */
const splayed = (key: string, side: -1 | 1) =>
  past(key, side, [side / 2, Math.sqrt(0.75), 0], 16.8);

/** A fist printed as shells of its own. */
const hand = (bounds: ISectionCutBounds): IPrintedPart => ({
  key: 'printed-hand',
  find: (mesh) => shellsWithin(mesh, bounds).flatMap((s) => s.triangles),
});

const PRINTED_PARTS: Readonly<Record<string, readonly IPrintedPart[]>> = {
  // The sword beside the right sleeve, from where it is clear of the fist.
  'excalibur-standard': [past('printed-blade', 1, [0, 1, 0], 8.25)],
  // The drill and the cutter, past the fasteners of their sleeves.
  'dig-lord-standard': [
    splayed('printed-drill', -1),
    splayed('printed-cutter', 1),
  ],
  // The fist below the right forearm, which the arm rail cuts at the wrist.
  'crimson-hawk-3': [hand({ lo: [12, -5, 10], hi: [20, 4, 19.3] })],
};

function partTree(mesh: IStripMesh, { key, find }: IPrintedPart): Tree {
  const triangles = find(mesh);
  if (!triangles.length) throw Error('Missing ' + key + ' on its print');
  return fragmentTree(mesh, [{ triangles }]);
}

/** The collisions of drawn guns with the printed parts of their own body. A
 * print without such a part has none. */
export function printedPartCheck(
  printId: string | undefined,
  body: readonly IMiniatureSurface[],
): (guns: readonly { readonly id: string; readonly tree: Tree }[]) => string[] {
  const parts = PRINTED_PARTS[printId ?? ''] ?? [];
  let trees: readonly { key: string; tree: Tree }[] | undefined;
  return (guns) => {
    if (!parts.length || !guns.length) return [];
    if (!trees) {
      const mesh = stripMesh(body, G.Upper);
      trees = parts.map((p) => ({ key: p.key, tree: partTree(mesh, p) }));
    }
    return guns.flatMap((gun) =>
      trees!
        .filter((part) => crosses(gun.tree, part.tree))
        .map((part) => 'collision:' + gun.id + '/' + part.key),
    );
  };
}
