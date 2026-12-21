/**
 * A light PPC sits below a clenched fist, angled down through the gap
 * between two long guards. Probe the socket along the printed shaft.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  composeFrames,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { armWall, armBacking } from './armShaft';
import {
  barrelAxis,
  barrelFaces,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import { splayedTriples } from './flankTriples';
import { printedFaces } from './printedInsert';
import { distance } from './seats';
import { profile } from './stripArmBore';
import { frontFace, removalShortfall, supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { matchingShell, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

const arm = L.RIGHT_ARM;
const warning = removalShortfall({ location: arm, rear: false }, 0, 1);

function sleeve(source: IStripResult, pose?: IFrame) {
  if (!source.warnings.includes(warning) || source.removals.length !== 3)
    return;
  const { height, lower } = galleryBounds(source.surfaces);
  const mesh = stripMesh(source.surfaces, G.Upper);
  const parts = mesh.shells.filter(
    (s) =>
      s.lo[0] > height * 0.2 &&
      s.lo[1] > 0 &&
      s.hi[2] < lower.hi[2] &&
      span(s, 1) > 3 * span(s, 0) &&
      span(s, 2) > 2 * span(s, 0) &&
      span(s, 2) < span(s, 1),
  );
  if (parts.length !== 1) return;
  const [part] = parts;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: part.id }, 1);
  const forward = pose
    ? new Vector3(...pose.forward)
    : armWall(faces, (v, n) => v.y > 0.6 * n);
  if (
    !forward ||
    forward.z > -0.45 ||
    forward.z < -0.7 ||
    Math.abs(forward.x) > 0.15
  )
    return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const frame: IFrame = {
    origin: [0, 0, 0],
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const local = stripMesh(
    transformByFrame(source.surfaces, invertFrame(frame)),
    G.Upper,
  );
  // Transform the whole arm so the supports, recess and adjacent fingers
  // participate in every ray. Verify membership after re-welding.
  const target = matchingShell(local, part);
  if (!target) return;
  const { lo, hi } = target;
  const c = supported(
    local,
    { kind: 'shell', shell: target.id, lo, hi },
    1,
    height,
    true,
  );
  if (
    c?.support === undefined ||
    c.reach < 4 * c.width ||
    c.reach > 5 * c.width ||
    Math.abs(c.width - c.height) > 0.05 * c.width
  )
    return;
  const neighbors = new ShellContacts(local).neighbors(c.shell);
  if (neighbors.length !== 2 || !neighbors.includes(c.support)) return;
  const [x, y, z] = c.center;
  const hit = frontFace(local, undefined, x, z, 1);
  if (hit.shell !== c.shell || hi[1] - hit.depth > c.width * 0.2) return;
  const shaft = barrelFaces(local, c, 1);
  for (const t of [0.05, 0.35, 0.65, 0.95]) {
    const slice = section(
      shaft,
      new Vector3(0, 1, 0),
      y + c.reach * t,
      new Vector3(1, 0, 0),
      new Vector3(0, 0, 1),
    );
    if (
      !slice ||
      Math.hypot(
        slice.x - x,
        slice.z - z,
        slice.width - c.width,
        slice.height - c.height,
      ) >
        0.05 * c.width
    )
      return;
  }
  const axis = barrelAxis(local, c, 1);
  if (!pose) {
    if (!axis) return;
    const { center, rim } = profile(local, c, axis);
    if (center < 0.06 || center > 0.25 || !rim.every((d) => d < center - 0.04))
      return;
  }
  // A coarse mesh may have replaced the raised lip with its flat floor.
  // Use its own wall sections and contact, then check both measurements.
  const measured = axis
    ? { ...axis, frame: composeFrames(frame, axis.frame) }
    : undefined;
  const supportAxis = measured
    ? undefined
    : {
        frame: { ...frame, origin: applyFrame(frame, [x, hi[1], z]) },
        width: c.width,
        height: c.height,
        reach: c.reach,
      };
  const edits = new StripEdits(mesh);
  if (!edits.remove(part.triangles)) return;
  const surfaces = edits.apply(source.surfaces);
  const tip = measured ?? supportAxis!;
  const depth = armBacking(surfaces, tip);
  if (depth === undefined || Math.abs(depth - tip.reach) > c.width * 0.01)
    return;
  const root: IRemoval = {
    location: arm,
    rear: false,
    kind: 'shell',
    center: applyFrame(frame, c.center),
    width: c.width,
    height: c.height,
    reach: c.reach,
    removedTriangles: part.triangles.length,
    capTriangles: 0,
    ...(measured ? { axis: measured } : { supportAxis }),
  };
  return {
    frame,
    root,
    strip: {
      surfaces,
      removals: [...source.removals, root],
      warnings: source.warnings.filter((w) => w !== warning),
    },
  };
}

/** The straight pulse laser on the opposite arm is fully separate.
 * An uneven coarse bevel can displace the estimated tip. Require the
 * same rear contact and the full shaft in both original meshes. */
function straight(
  original: IStripResult['surfaces'],
  root: IRemoval,
  axis: IBarrelAxis,
) {
  const faces = printedFaces(stripMesh(original, G.Upper), root);
  if (
    !faces ||
    !root.reach ||
    !root.axis ||
    axis.frame.forward[1] < 0.9999 ||
    distance(root.axis.frame.forward, axis.frame.forward) > 0.02 ||
    Math.abs(root.reach - axis.reach) > axis.width * 0.01 ||
    distance(applyFrame(axis.frame, [0, -axis.reach, 0]), root.center) >
      axis.width * 0.01
  )
    return false;
  const [x, y, z] = root.center;
  // Sample up to the last cylindrical wall before the tapered muzzle lip.
  for (const t of [0.08, 0.42, 0.8, 0.95]) {
    const slice = section(
      faces,
      new Vector3(0, 1, 0),
      y + t * root.reach,
      new Vector3(1, 0, 0),
      new Vector3(0, 0, 1),
    );
    if (
      !slice ||
      Math.hypot(slice.x - x, slice.z - z) > 0.04 * axis.width ||
      Math.abs(slice.width - axis.width) > 0.02 * axis.width ||
      Math.abs(slice.height - axis.height) > 0.08 * axis.height
    )
      return false;
  }
  return true;
}

export function pairedPitchedSleeve(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  base: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | (IArmStrips & { readonly axes: ReadonlyMap<IRemoval, IBarrelAxis> })
  | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.requested !== 5 ||
    status.weapons.some((w) => w.isRearMounted !== false) ||
    !status.weapons.some(
      (w) => w.location === arm && w.style === 'ppc.light.s1',
    ) ||
    !status.weapons.some(
      (w) => w.location === L.LEFT_ARM && w.style === 'pulse.s3',
    ) ||
    !splayedTriples(base.high.removals.filter((r) => r.openings === 3))
  )
    return;
  const high = sleeve(base.high),
    low = high && sleeve(base.low, high.frame);
  if (!high || !low || !pairedBarrel(low.root, high.root)) return;
  const a = base.high.removals.find((r) => r.location === L.LEFT_ARM),
    b = base.low.removals.find((r) => r.location === L.LEFT_ARM);
  const axes = new Map<IRemoval, IBarrelAxis>();
  if (a?.axis && b && straight(studio, a, a.axis) && straight(board, b, a.axis))
    axes.set(b, a.axis);
  return { high: high.strip, low: low.strip, axes };
}
