/**
 * A lone torso cannon may sit on a raised roof behind a low cockpit.
 * Its stock location still owns the socket, regardless of the barrel angle.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { galleryEyes, IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import {
  barrelAxis,
  barrelFaces,
  firstHit,
  type IBarrelAxis,
} from './barrelAxis';
import { frontFace, supported } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { barrelRails } from './stripRails';
import { attachedOnlyTo, shellTree, span } from './stripShellGeometry';

type Eye = ReturnType<typeof galleryEyes>['eye'];
type Shell = IStripMesh['shells'][number];

/** A center weapon must overlap the glass laterally. A side weapon must
 * lie entirely outside it on the declared side, even when the muzzle toes in. */
function aligned(piece: IProtrusion, eye: Eye, location: L): boolean {
  if (location === L.LEFT_TORSO) return piece.hi[0] < eye.lo[0];
  if (location === L.RIGHT_TORSO) return piece.lo[0] > eye.hi[0];
  return (
    location === L.CENTER_TORSO &&
    piece.hi[0] > eye.lo[0] &&
    piece.lo[0] < eye.hi[0]
  );
}

/** A projected box can enclose unrelated fragments, especially on a
 * turned barrel. Every vertex of any extra detail must be surrounded
 * by the actual barrel in both directions along all three local axes. */
function enclosedDetails(
  mesh: IStripMesh,
  gun: ICandidate,
  axis: IBarrelAxis,
): boolean {
  const nested = nestedTubes(mesh, gun, 1);
  if (!nested.length) return true;
  const faces = barrelFaces(mesh, gun, 1);
  const aim = new Vector3().fromArray(axis.frame.forward);
  const up = new Vector3().fromArray(axis.frame.up);
  const directions = [aim, up, aim.clone().cross(up)].flatMap((v) => [
    v,
    v.clone().negate(),
  ]);
  const vertices = new Set<number>();
  for (const t of nested) {
    if (mesh.protectedFaces.has(t)) return false;
    for (let i = 0; i < 3; i++) vertices.add(mesh.indices[3 * t + i]);
  }
  for (const id of vertices) {
    const point = new Vector3().fromArray(mesh.positions, 3 * id);
    for (const direction of directions) {
      const d = firstHit(new Ray(point, direction), faces);
      if (!(d > 0 && d < axis.reach)) return false;
    }
  }
  return true;
}

/** The support can be the roof itself or a separate collar on it.
 * A breech contained behind the seat must stay attached to the roof
 * independently of the barrel. Any other contact vetoes the removal. */
function supportedByRoof(
  mesh: IStripMesh,
  gun: ICandidate,
  roof: Shell,
): boolean {
  if (gun.support === undefined) return false;
  const main = mesh.shells[gun.shell];
  const contact = mesh.shells[gun.support];
  const backing = shellTree(mesh, roof.id);
  if (
    contact !== roof &&
    (contact.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      contact.lo[2] >= main.lo[2] ||
      contact.hi[2] <= main.hi[2] ||
      !crosses(shellTree(mesh, contact.id), backing))
  )
    return false;
  const behind = mesh.shells.filter(
    (s) =>
      s !== main &&
      s !== roof &&
      s !== contact &&
      s.hi[1] < gun.center[1] &&
      s.lo.every(
        (v, i) =>
          v > roof.lo[i] &&
          s.hi[i] < roof.hi[i] &&
          v < main.hi[i] &&
          s.hi[i] > main.lo[i],
      ),
  );
  if (!behind.every((s) => crosses(shellTree(mesh, s.id), backing)))
    return false;
  return attachedOnlyTo(mesh, main, [contact.id, ...behind.map((s) => s.id)]);
}

/** Only for a lone front torso gun after the normal search finds nothing.
 * Require an independently measured muzzle and a single broad housing
 * physically joined to the hull that bears the visor. */
export function dorsalCannon(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
  location: L,
  barrels: readonly IProtrusion[],
  fused: readonly IProtrusion[],
): ICandidate | undefined {
  if (!eye.has || eye.lo[0] >= 0 || eye.hi[0] <= 0 || barrels.length !== 1)
    return;
  const [piece] = barrels;
  if (
    piece.kind !== 'shell' ||
    piece.insert !== undefined ||
    piece.lo[2] <= eye.hi[2] + height * 0.1 ||
    piece.hi[1] >= eye.lo[1] ||
    !aligned(piece, eye, location) ||
    fused.some((p) => p.shell !== piece.shell && p.hi[2] > eye.hi[2])
  )
    return;
  const gun = supported(mesh, piece, 1, height);
  if (!gun) return;
  const axis = barrelAxis(mesh, gun, 1);
  if (
    !axis ||
    axis.reach < 1.5 * Math.max(axis.width, axis.height) ||
    axis.reach < height * 0.1 ||
    barrelRails(mesh, gun, axis).length
  )
    return;
  const [x, , z] = axis.frame.origin;
  if (frontFace(mesh, undefined, x, z, 1).shell !== gun.shell) return;
  const roofs = mesh.shells.filter(
    (s) =>
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      s.lo[2] > eye.hi[2] &&
      s.lo[1] < -axis.reach &&
      span(s, 0) > 2 * axis.width &&
      Math.abs(s.hi[1] - gun.center[1]) <
        Math.min(axis.width, axis.height) * 0.3 &&
      [0, 2].every((i) => s.lo[i] < gun.lo[i] && s.hi[i] > gun.hi[i]) &&
      !s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  if (roofs.length !== 1) return;
  const [roof] = roofs;
  const hull = mesh.shells.filter(
    (s) =>
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (
    hull.length !== 1 ||
    !crosses(shellTree(mesh, roof.id), shellTree(mesh, hull[0].id)) ||
    !supportedByRoof(mesh, gun, roof) ||
    !enclosedDetails(mesh, gun, axis)
  )
    return;
  return gun;
}
