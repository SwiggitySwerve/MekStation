/**
 * A deep removable launcher on either side of a turret can run right
 * through its housing. Require the same retained support under all four
 * bores and behind their exhausts. Never remove only one side.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IProtrusion } from './stripCandidates';
import type { IStripMesh, StripEdits, galleryEyes } from './stripMesh';
import type { IRemoval } from './types';

import { launcherOutline } from './launcherOutline';
import { frontFace, supported } from './stripCandidates';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Eye = ReturnType<typeof galleryEyes>['eye'];
type Accepts = (p: Pick<IProtrusion, 'lo' | 'hi'>) => boolean;

function cartridge(
  mesh: IStripMesh,
  contacts: ShellContacts,
  eye: Eye,
  height: number,
  part: IStripMesh['shells'][number],
) {
  const { id, lo, hi, triangles } = part;
  const size = span(part, 0);
  if (
    size < height * 0.04 ||
    size > height * 0.18 ||
    Math.abs(span(part, 2) - size) > size * 0.02 ||
    span(part, 1) < 2 * size ||
    span(part, 1) > 3 * size ||
    (lo[0] <= eye.hi[0] && hi[0] >= eye.lo[0]) ||
    lo[2] > eye.hi[2] ||
    hi[2] < eye.lo[2] ||
    triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const piece = { kind: 'shell' as const, shell: id, lo, hi };
  const seat = supported(mesh, piece, 1, height, true);
  if (!seat || seat.support === undefined || seat.reach >= size / 3) return;
  const housing = mesh.shells[seat.support];
  if (
    ![0, 2].every((i) => housing.lo[i] < lo[i] && housing.hi[i] > hi[i]) ||
    housing.hi[1] <= hi[1]
  )
    return;
  const others = contacts.neighbors(id);
  const core = others.find((i) => i !== housing.id);
  if (
    others.length !== 2 ||
    !others.includes(housing.id) ||
    core === undefined ||
    !contacts.neighbors(housing.id).includes(core)
  )
    return;
  const face = launcherOutline(mesh, id, 1, 4);
  if (
    !face?.wells ||
    face.wells.length !== 4 ||
    face.projected ||
    face.frame.forward[1] < 0.9999
  )
    return;
  const [x, y, z] = seat.center;
  const tolerance = size * 0.005;
  const rear = frontFace(mesh, undefined, x, z, -1);
  const web = frontFace(mesh, undefined, x, z, 1);
  if (
    rear.shell !== housing.id ||
    web.shell !== id ||
    Math.abs(web.depth - hi[1]) > tolerance
  )
    return;
  const sides = new Set<number>();
  for (const w of face.wells) {
    const [u, , v] = applyFrame(face.frame, [w.x, 0, w.z]);
    const axis = Math.abs(w.x) > Math.abs(w.z) ? 0 : 1;
    if (Math.min(Math.abs(w.x), Math.abs(w.z)) > w.radius * 0.4) return;
    sides.add((axis === 0 ? w.x : w.z) > 0 ? axis + 2 : axis);
    const bore = frontFace(mesh, undefined, u, v, 1);
    const tail = frontFace(mesh, undefined, u, v, -1);
    if (
      bore.shell !== id ||
      tail.shell !== id ||
      bore.depth <= y ||
      hi[1] - bore.depth < seat.reach * 0.6 ||
      tail.depth <= rear.depth
    )
      return;
    for (const sign of [1, -1]) {
      const wall = frontFace(mesh, piece, u, v, sign);
      if (
        wall.shell !== housing.id ||
        wall.triangle === undefined ||
        mesh.protectedFaces.has(wall.triangle) ||
        Math.abs(wall.depth - (sign > 0 ? y : rear.depth)) > tolerance
      )
        return;
    }
  }
  if (sides.size === 4) return { part, core, housing, face, seat };
}

export function quadDrums(
  mesh: IStripMesh,
  edits: StripEdits,
  eye: Eye,
  height: number,
  left: Accepts,
  right: Accepts,
): IRemoval[] {
  if (!eye.has || mesh.group !== G.Upper) return [];
  const contacts = new ShellContacts(mesh);
  const matches = mesh.shells.flatMap((s) => {
    if (!left(s) && !right(s)) return [];
    const fit = cartridge(mesh, contacts, eye, height, s);
    return fit ? [fit] : [];
  });
  if (matches.length !== 2) return [];
  const [a, b] = matches.sort((u, v) => u.seat.center[0] - v.seat.center[0]);
  const tol = Math.min(a.seat.width, b.seat.width) * 0.005;
  if (
    !left(a.part) ||
    !right(b.part) ||
    a.core !== b.core ||
    a.housing === b.housing ||
    a.seat.center.some(
      (p, i) => Math.abs((i === 0 ? -p : p) - b.seat.center[i]) > tol,
    ) ||
    Math.abs(a.seat.width - b.seat.width) > tol ||
    Math.abs(a.seat.reach - b.seat.reach) > tol ||
    !edits.remove([...a.part.triangles, ...b.part.triangles])
  )
    return [];
  return [a, b].map(({ part, face, seat }, i) => ({
    kind: 'shell',
    location: i ? L.RIGHT_TORSO : L.LEFT_TORSO,
    rear: false,
    openings: 4,
    center: seat.center,
    width: seat.width,
    height: seat.height,
    reach: seat.reach,
    face,
    removedTriangles: part.triangles.length,
    capTriangles: 0,
  }));
}
