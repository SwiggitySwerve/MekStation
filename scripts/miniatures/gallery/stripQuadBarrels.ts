/**
 * A quad's torso guns can sit beside a low visor or above a turret bearing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { galleryEyes, IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis, barrelFaces, section } from './barrelAxis';
import { barrelShape, frontFace, supported } from './stripCandidates';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Eye = ReturnType<typeof galleryEyes>['eye'];

/** The projected center of a long, turned turret gun may miss its own
 * collar. Recheck the measured root against the same exposed backing. */
export function turretContact(
  mesh: IStripMesh,
  gun: ICandidate,
  record: IRemoval,
): IRemoval {
  const { axis } = record;
  if (!axis || gun.support === undefined || gun.kind !== 'shell' || record.rear)
    return record;
  const center = applyFrame(axis.frame, [0, -axis.reach, 0]);
  const size = Math.min(axis.width, axis.height);
  if (
    Math.hypot(...center.map((n, i) => n - gun.center[i])) <=
      0.5 * Math.min(gun.width, gun.height) ||
    center.some((v, i) => v < gun.lo[i] || v > gun.hi[i])
  )
    return record;
  const hit = frontFace(mesh, gun, center[0], center[2], 1);
  if (
    hit.shell !== gun.support ||
    hit.triangle === undefined ||
    mesh.protectedFaces.has(hit.triangle) ||
    Math.abs(hit.depth - center[1]) > size * 1e-4
  )
    return record;
  return {
    ...record,
    center,
    reach: axis.frame.origin[1] - center[1],
    width: axis.width,
    height: axis.height,
  };
}

/** A coarser duplicate can lose the actual recess. Rounded sections
 * on the exposed shaft can corroborate its shape, never its direction. */
function roundedShaft(mesh: IStripMesh, gun: ICandidate): boolean {
  const faces = barrelFaces(mesh, gun, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  let coarse = 0;
  return [0.3, 0.5, 0.65].every((t) => {
    const contour: [number, number][] = [];
    const s = section(faces, y, gun.center[1] + t * gun.reach, x, z, contour);
    if (
      !s ||
      Math.hypot(s.x - gun.center[0], s.z - gun.center[2]) >=
        0.15 * Math.min(s.width, s.height) ||
      s.width <= gun.width * 0.5 ||
      s.height <= gun.height * 0.5
    )
      return false;
    // On a lined tube the simplified rear section can catch a lip. Keep
    // the other two round, and always reject the corners of a square rod.
    let radius = 0;
    for (const [u, v] of contour)
      radius = Math.max(
        radius,
        Math.hypot((u - s.x) / s.width, (v - s.z) / s.height),
      );
    if (radius < 0.66) return true;
    return gun.insert !== undefined && radius < 0.68 && ++coarse === 1;
  });
}

/** A lens or liner may hide the backing on the center ray. Take just
 * one enclosed insert, and only when both intersect the same backing. */
function socket(
  mesh: IStripMesh,
  contacts: ShellContacts,
  part: IProtrusion,
  height: number,
): ICandidate | undefined {
  const { lo, hi, shell } = part;
  const neighbors = contacts.neighbors(shell);
  const inner = neighbors.filter((id) => {
    const s = mesh.shells[id];
    return (
      s.lo.every((v, i) => v >= lo[i] && s.hi[i] <= hi[i]) &&
      [0, 2].every((i) => span(s, i) > (hi[i] - lo[i]) * 0.4)
    );
  });
  if (inner.length > 1) return;
  const [insert] = inner;
  const gun = supported(
    mesh,
    { ...part, insert },
    1,
    height,
    insert !== undefined,
  );
  if (!gun || gun.support === undefined || !neighbors.includes(gun.support))
    return;
  const backing = mesh.shells[gun.support];
  if (span(backing, 0) <= gun.width || span(backing, 2) <= gun.height) return;
  if (
    insert !== undefined &&
    (!contacts.neighbors(insert).includes(backing.id) ||
      mesh.shells[insert].triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const [x, y, z] = gun.center;
  const tip = frontFace(mesh, undefined, x, z, 1);
  if (
    (tip.shell !== shell && tip.shell !== insert) ||
    tip.depth <= y ||
    hi[1] - tip.depth > 0.3 * Math.min(gun.width, gun.height)
  )
    return;
  return gun;
}

/** Search for an exact battery on the requested side of the visor. The
 * original waist may exclude lower sockets or include chin details. A
 * competing muzzle at visor height or higher remains ambiguous. */
export function quadTorsoBarrels(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
  location: L,
  count: number,
  separate: readonly IProtrusion[],
  current: readonly ICandidate[],
): ICandidate[] | undefined {
  if (!eye.has || eye.lo[0] >= 0 || eye.hi[0] <= 0) return;
  const contacts = new ShellContacts(mesh);
  const guns: ICandidate[] = [];
  const measured = new Set<number>();
  for (const p of separate) {
    if (p.hi[2] < eye.lo[2] || p.hi[1] <= 0 || !barrelShape(p, height))
      continue;
    if (
      location === L.LEFT_TORSO
        ? p.hi[0] >= eye.lo[0]
        : location === L.RIGHT_TORSO
          ? p.lo[0] <= eye.hi[0]
          : p.lo[0] >= 0 || p.hi[0] <= 0 || p.lo[2] <= eye.hi[2]
    )
      continue;
    const gun = socket(mesh, contacts, p, height);
    if (!gun) continue;
    if (barrelAxis(mesh, gun, 1)) measured.add(p.shell);
    else if (!roundedShaft(mesh, gun)) continue;
    guns.push(gun);
  }
  const singles = guns.filter((g) => !guns.some((p) => p.insert === g.shell));
  if (singles.length !== count) return;
  for (const g of singles) {
    if (
      measured.has(g.shell) ||
      g.insert !== undefined ||
      singles.some(
        (peer) => measured.has(peer.shell) && peer.support === g.support,
      )
    )
      continue;
    // A simplified muzzle can be corroborated by an independently
    // measured twin on the same armor. Never copy its aim across.
    const tolerance = 0.1 * Math.min(g.width, g.height);
    const twin = separate.filter((p) =>
      [0, 1, 2].every(
        (i) =>
          Math.abs(p.lo[i] - (i ? g.lo[i] : -g.hi[i])) <= tolerance &&
          Math.abs(p.hi[i] - (i ? g.hi[i] : -g.lo[i])) <= tolerance,
      ),
    );
    if (twin.length !== 1) return;
    const mate = socket(mesh, contacts, twin[0], height);
    if (!mate || mate.support !== g.support || !barrelAxis(mesh, mate, 1))
      return;
  }
  if (
    current.some(
      (c) =>
        c.hi[2] >= eye.lo[2] &&
        !singles.some((p) => p.shell === c.shell || p.insert === c.shell),
    )
  )
    return;
  return singles;
}
