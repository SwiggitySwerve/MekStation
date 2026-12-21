/**
 * A rotating quad turret can carry a canted cassette and one shallow
 * upper gun over each longer barrel. The cassette can touch the casting
 * at one shared vertex after board simplification.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { galleryEyes, IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis } from './barrelAxis';
import { components } from './bayComponents';
import { launcherOutline } from './launcherOutline';
import { pointInsert } from './pointInsert';
import { printedShell } from './printedInsert';
import { barrelShape, frontFace, supported } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import { attachedOnlyTo } from './stripShellGeometry';
import { wellGraph } from './stripWells';

type Eye = ReturnType<typeof galleryEyes>['eye'];
const flanks = [L.LEFT_TORSO, L.RIGHT_TORSO];

/** Resolve the one point contact for measurement only. A side triangle
 * belongs to the cassette only when every vertex is already on its wall.
 * No cut is allowed through a retained edge. */
function separate(source: IStripMesh, eye: Eye) {
  const data = wellGraph(source);
  const parts = components(data);
  const candidates = parts.filter(
    ({ box: { min, max } }) =>
      min.x < eye.lo[0] &&
      max.x > eye.hi[0] &&
      min.y < 0 &&
      max.y > 0 &&
      max.y < eye.lo[1] &&
      min.z >= eye.lo[2] &&
      min.z <= eye.hi[2] &&
      max.z > eye.hi[2],
  );
  if (candidates.length !== 1) return;
  const [part] = candidates;
  const walls = [part.box.min.x, part.box.max.x];
  return pointInsert(
    data,
    part,
    (p) => walls.includes(p.x),
    (points) => walls.some((x) => points.every((p) => p.x === x)),
  );
}

function launcher(
  mesh: IStripMesh,
  id: number,
  eye: Eye,
  height: number,
  openings: number,
) {
  const part = mesh.shells[id];
  const { lo, hi, triangles } = part;
  const piece = { kind: 'shell' as const, shell: id, lo, hi };
  const face = launcherOutline(mesh, id, 1, openings);
  if (
    !face?.wells ||
    face.projected ||
    face.ramp ||
    face.wells.length !== openings ||
    face.frame.forward[2] <= 0 ||
    face.frame.forward[1] < 0.95 ||
    !launcherPlate(mesh, piece, 1, height, openings, () => face)
  )
    return;
  const fit = supported(mesh, piece, 1, height, true);
  if (
    !fit ||
    fit.support === undefined ||
    !attachedOnlyTo(mesh, part, [fit.support])
  )
    return;
  const holder = mesh.shells[fit.support];
  if (![0, 2].every((i) => holder.lo[i] < lo[i] && holder.hi[i] > hi[i]))
    return;
  const insert = printedShell(mesh, id, face);
  for (const w of face.wells) {
    const [x, y, z] = applyFrame(face.frame, [w.x, 0, w.z]);
    if (z <= eye.hi[2] || y >= eye.lo[1] || !insert.open(w)) return;
    const floor = frontFace(mesh, undefined, x, z, 1);
    const support = frontFace(mesh, piece, x, z, 1);
    if (
      floor.shell !== id ||
      support.shell !== holder.id ||
      support.triangle === undefined ||
      mesh.protectedFaces.has(support.triangle) ||
      support.depth >= floor.depth ||
      y - support.depth > fit.reach
    )
      return;
  }
  const { width, center, reach } = fit;
  const removal: IRemoval = {
    kind: 'shell',
    location: L.CENTER_TORSO,
    rear: false,
    openings,
    center,
    width,
    height: fit.height,
    reach,
    face,
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  return { removal, holder, triangles };
}

/** Two broad muzzles sit mostly inside their own sleeves. Match each
 * axis to a visible blind tip over the measured lower gun, and require
 * contact with both the side sleeve and the central casting. */
function upperGun(
  mesh: IStripMesh,
  holder: number,
  height: number,
  low: IRemoval,
) {
  const [x, , z] = low.center;
  const guns = mesh.shells.flatMap(({ id, lo, hi, triangles }) => {
    if (
      lo[2] <= z + low.height / 2 ||
      Math.abs((lo[0] + hi[0]) / 2 - x) > low.width * 0.1 ||
      triangles.some((f) => mesh.protectedFaces.has(f))
    )
      return [];
    const piece = { kind: 'shell' as const, shell: id, lo, hi };
    if (!barrelShape(piece, height)) return [];
    const fit = supported(mesh, piece, 1, height, true);
    if (
      !fit ||
      fit.support === undefined ||
      fit.support === holder ||
      fit.reach >= fit.height / 2 ||
      fit.width < low.width ||
      !attachedOnlyTo(mesh, mesh.shells[id], [holder, fit.support])
    )
      return [];
    const sleeve = mesh.shells[fit.support];
    if (![0, 2].every((k) => sleeve.lo[k] < lo[k] && sleeve.hi[k] > hi[k]))
      return [];
    const axis = barrelAxis(mesh, fit, 1);
    if (!axis || axis.frame.forward[1] < 0.99) return [];
    const [u, y, v] = fit.center;
    const tip = frontFace(mesh, undefined, u, v, 1);
    if (tip.shell !== id || tip.depth <= y || tip.depth >= hi[1]) return [];
    const removal: IRemoval = {
      kind: 'shell',
      location: low.location,
      rear: false,
      center: fit.center,
      width: fit.width,
      height: fit.height,
      reach: fit.reach,
      axis,
      removedTriangles: triangles.length,
      capTriangles: 0,
    };
    return [{ removal, triangles }];
  });
  if (guns.length === 1) return guns[0];
}

export function quadCrown(
  source: IStripMesh,
  edits: StripEdits,
  eye: Eye,
  height: number,
  openings: number,
  lower: readonly IRemoval[],
): IRemoval[] {
  if (
    !eye.has ||
    lower.length !== 2 ||
    lower.some((r) => r.kind !== 'shell' || r.rear || !r.axis || r.openings)
  )
    return [];
  const selection = separate(source, eye);
  if (!selection) return [];
  const { mesh, id } = selection;
  const rack = launcher(mesh, id, eye, height, openings);
  if (!rack) return [];
  const parts = [rack.removal];
  const remove = [...rack.triangles];
  for (const side of flanks) {
    const low = lower.find((r) => r.location === side);
    if (!low) return [];
    const gun = upperGun(mesh, rack.holder.id, height, low);
    if (!gun) return [];
    parts.push(gun.removal);
    remove.push(...gun.triangles);
  }
  const [, left, right] = parts;
  const tolerance = Math.min(left.height, right.height) * 0.01;
  if (
    left.center.some(
      (v, i) => Math.abs((i === 0 ? -v : v) - right.center[i]) > tolerance,
    ) ||
    Math.abs(left.width - right.width) > tolerance ||
    Math.abs(left.height - right.height) > tolerance ||
    Math.abs(left.reach! - right.reach!) > tolerance
  )
    return [];
  return edits.remove(remove) ? parts : [];
}
