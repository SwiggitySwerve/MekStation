/**
 * A forearm pod can include a short optical sleeve in the same shell as
 * its carrier. Separate just the sleeve, leaving the arm and hand intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ITrimBox } from '../mounts/trimTypes';
import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { batteryArms } from './armBatteryProof';
import { barrelFaces, type IBarrelAxis } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { crossedSleeve } from './crossedSleeve';
import { forearmLaserProfile } from './forearmLaserProfile';
import { frontFace, removalShortfall } from './stripCandidates';
import {
  stripMesh,
  StripEdits,
  galleryBounds,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

function inspect(
  strip: IStripResult,
  location: L,
  rigid: boolean,
  studio: boolean,
) {
  const { surfaces } = strip;
  const group = rigid ? G.Lower : G.Upper;
  const mesh = stripMesh(surfaces, group);
  const { floor, height } = galleryBounds(surfaces);
  const sign = location === L.LEFT_ARM ? -1 : 1;
  const claims = mesh.shells.flatMap((s) => {
    const { lo, hi } = s;
    const outside = sign > 0 ? hi[0] : -lo[0];
    if (
      sign * (sign > 0 ? lo[0] : hi[0]) <= 0 ||
      outside < 0.16 * height ||
      lo[2] < floor + 0.48 * height ||
      hi[1] < 0.2 * height ||
      span(s, 1) < 1.1 * span(s, 0) ||
      span(s, 1) < 1.5 * span(s, 2) ||
      span(s, 2) < 0.075 * height ||
      span(s, 2) > 0.16 * height
    )
      return [];
    const faces = barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1);
    const axis = forearmLaserProfile(faces, hi[1], height, studio);
    if (!axis || sign * axis.frame.forward[0] > 0.01) return [];
    const [x, , z] = axis.frame.origin;
    if (frontFace(mesh, undefined, x, z, 1).shell !== s.id) return [];
    return [{ s, axis }];
  });
  if (!claims.length && !rigid) {
    const sleeve = crossedSleeve(mesh, floor, height, sign, studio);
    if (sleeve)
      return trimLaserSleeve(
        mesh,
        surfaces,
        location,
        sleeve.shell,
        sleeve.axis,
        sleeve.box,
      );
  }
  if (claims.length !== 1) return;
  const [{ s, axis }] = claims;
  return trimLaserSleeve(mesh, surfaces, location, s, axis);
}

/** Require a closed collar and all original contacts on the shortened sleeve. */
export function trimLaserSleeve(
  mesh: IStripMesh,
  surfaces: IStripResult['surfaces'],
  location: L,
  s: IStripMesh['shells'][number],
  axis: IBarrelAxis,
  box?: ITrimBox,
): { body: IStripResult['surfaces']; root: IRemoval } | undefined {
  const { group } = mesh;
  const { width, height: diameter, reach, frame } = axis;
  const center = applyFrame(frame, [0, -reach, 0]);
  const links = new ShellContacts(mesh).neighbors(s.id);
  if (!links.length) return;
  const edits = new StripEdits(mesh);
  let cut;
  try {
    cut = trimProtrusion(mesh, {
      shell: s.id,
      plane: { point: center, normal: frame.forward },
      box: box ?? { lo: s.lo, hi: s.hi },
    });
  } catch (error) {
    if (isTrimError(error)) return;
    throw error;
  }
  const [cap] = cut.caps;
  if (
    cut.caps.length !== 1 ||
    cap.loops !== 1 ||
    cut.pieces.filter((p) => p.removed).length !== 1 ||
    cap.area < 0.65 * width * diameter ||
    cap.area > 1.05 * width * diameter ||
    Math.hypot(...cap.centre.map((v, i) => v - center[i])) > 0.05 * width ||
    !edits.trim(cut)
  )
    return;
  const body = edits.apply(surfaces);
  const bare = stripMesh(body, group);
  const hit = frontFace(bare, undefined, center[0], center[2], 1);
  if (
    bare.shells.length !== mesh.shells.length ||
    hit.shell === undefined ||
    bare.shells[hit.shell].lo[1] !== s.lo[1] ||
    Math.abs(hit.depth - center[1]) > 0.005 * width
  )
    return;
  // Rebuilding the paint groups can change shell ordinals. Require the
  // original contacts, identified by their untouched geometry.
  const retained = new ShellContacts(bare).neighbors(hit.shell);
  if (
    retained.length !== links.length ||
    links.some((id) => {
      const original = mesh.shells[id];
      return !retained.some((other) => {
        const next = bare.shells[other];
        return (
          next.triangles.length === original.triangles.length &&
          next.lo.every(
            (v, i) => v === original.lo[i] && next.hi[i] === original.hi[i],
          )
        );
      });
    })
  )
    return;
  const root: IRemoval = {
    location,
    rear: false,
    kind: 'trim',
    center,
    width,
    height: diameter,
    reach,
    axis,
    removedTriangles: cut.removed.length + cut.clipped.length,
    capTriangles: cut.capTriangles,
  };
  return { body, root };
}

/** A compatible stock arm is necessary even for an unlabeled appearance.
 * Adding a measured socket never establishes the identity of the print. */
export function pairedForearmLaser(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (geometry.configuration !== C.BIPED || status.issues) return;
  const guns = status.weapons.filter(
    (w) => w.location && batteryArms.includes(w.location),
  );
  const [gun] = guns;
  if (
    guns.length !== 1 ||
    !gun.location ||
    gun.style !== 'laser.s2' ||
    gun.isRearMounted !== false
  )
    return;
  const { location } = gun;
  const warning = removalShortfall({ location, rear: false }, 0, 1);
  if (
    [high, low].some(
      (strip) =>
        !strip.warnings.includes(warning) ||
        strip.removals.some((r) => r.location === location),
    )
  )
    return;
  const studio = inspect(high, location, geometry.rigid, true);
  const board = studio && inspect(low, location, geometry.rigid, false);
  if (!studio || !board || !pairedBarrel(board.root, studio.root)) return;
  const apply = (strip: IStripResult, fit: typeof studio) => ({
    surfaces: fit.body,
    removals: [...strip.removals, fit.root],
    warnings: strip.warnings.filter((w) => w !== warning),
  });
  return { high: apply(high, studio), low: apply(low, board) };
}
