/**
 * A long keyed PPC beside two recessed pulse lasers. The reduced casting
 * advances differently at each lens, but preserves the two buried shafts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { IClusterFit, IClusterInput } from './armClusters';
import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { armBacking } from './armShaft';
import {
  barrelFaces,
  exposedPlanes,
  roundRing,
  seatedBarrel,
  type IBarrelAxis,
  type Face,
} from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { inboardFit } from './inboardLenses';
import { sleeve } from './lightCannons';
import { offsetContact } from './offsetBarrel';
import { pairedRemovals } from './registration';
import { profile } from './stripArmBore';
import { backs } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';
import { matchesLensShaft } from './stripPairedLenses';
import {
  attachedOnlyTo,
  shellWitness,
  witnessedShell,
} from './stripShellGeometry';

/** The raised key biases the bounding box. Require two coaxial circles
 * at opposite ends of the shaft. Only the studio lip can prove the bore. */
function cannon(
  mesh: IStripMesh,
  c: ICandidate,
  faces: readonly Face[],
  studio: boolean,
) {
  const points = new Set(faces.flat());
  const rings = [...exposedPlanes(points, c, 1)]
    .flatMap(([y, row]) => {
      const ring = row.length >= 5 && roundRing(row, Math.PI * 0.85);
      return ring ? [{ ...ring, y }] : [];
    })
    .sort((a, b) => b.radius - a.radius);
  const [collar, lip, floor] = rings;
  if (rings.length !== (studio ? 3 : 1)) return;
  const { x, z, radius } = collar;
  const rear = [...points].filter(
    (p) =>
      p.y === c.lo[1] && Math.abs(collar.distance(p) - radius) < radius * 0.01,
  );
  const heel = rear.length >= 5 && roundRing(rear, Math.PI * 0.85);
  if (
    !heel ||
    Math.hypot(heel.x - x, heel.z - z) > radius * 0.01 ||
    Math.abs(heel.radius - radius) > radius * 0.01 ||
    c.reach < 8 * radius ||
    c.hi[1] - collar.y < radius * 0.25 ||
    c.hi[1] - collar.y > radius * 0.35
  )
    return;
  if (
    studio &&
    (!(collar.y < floor.y && floor.y < lip.y && floor.radius < lip.radius) ||
      [lip, floor].some((r) => Math.hypot(r.x - x, r.z - z) > radius * 0.01))
  )
    return;
  const tip = new Vector3(x, c.hi[1], z);
  const shaft = {
    middle: tip,
    forward: new Vector3(0, 1, 0),
    up: new Vector3(0, 0, 1),
    right: new Vector3(1, 0, 0),
    width: 2 * radius,
    height: 2 * radius,
  };
  const axis = seatedBarrel(mesh, c, faces, shaft, tip);
  if (!axis) return;
  if (studio) {
    const bore = profile(mesh, c, axis);
    if (
      !(
        bore.center > 0.1 &&
        bore.center < 0.2 &&
        bore.rim.every((d) => d < 0.03)
      )
    )
      return;
  }
  return axis;
}

function observe(
  original: IStripResult['surfaces'],
  strip: IStripResult,
  studio: boolean,
) {
  const roots = strip.removals.filter((r) => r.location === L.RIGHT_ARM);
  if (
    roots.length !== 3 ||
    roots.some(
      (r) => r.rear || r.openings || r.stockPiece || r.capTriangles || !r.reach,
    )
  )
    return;
  const [long, ...short] = roots.sort((a, b) => b.reach! - a.reach!);
  const mesh = stripMesh(original, G.Upper),
    bare = stripMesh(strip.surfaces, G.Upper);
  const { height } = galleryBounds(original);
  const measure = (root: IRemoval) => {
    const c = sleeve(mesh, root, height);
    if (c?.support === undefined) return;
    const gun = mesh.shells[c.shell];
    const support = witnessedShell(bare, shellWitness(mesh.shells[c.support]));
    if (
      !support ||
      !backs(bare, support, root) ||
      witnessedShell(bare, shellWitness(gun))
    )
      return;
    const faces = barrelFaces(mesh, c, 1);
    const axis = root === long ? cannon(mesh, c, faces, studio) : root.axis;
    if (!axis || !matchesLensShaft(mesh, c, axis)) return;
    if (root === long) {
      if (
        studio
          ? !root.axis || !barrelAxesAgree(axis, root.axis)
          : root.axis || root.supportAxis
      )
        return;
    } else if (
      !attachedOnlyTo(mesh, gun, [c.support]) ||
      axis.reach >= axis.width * 0.5 ||
      gun.hi[1] - gun.lo[1] < axis.width * 3
    )
      return;
    const backing = armBacking(strip.surfaces, axis);
    if (
      backing === undefined ||
      Math.abs(backing - axis.reach) > axis.width * 0.001
    )
      return;
    return { axis, c, faces, root, support };
  };
  const ppc = measure(long);
  const [lower, upper] = short
    .sort((a, b) => a.center[2] - b.center[2])
    .map(measure);
  if (
    !ppc ||
    !lower ||
    !upper ||
    lower.support !== upper.support ||
    ppc.support === lower.support ||
    lower.c.hi[2] >= ppc.c.lo[2] ||
    upper.c.lo[2] <= ppc.c.hi[2] ||
    [lower, upper].some((g) => g.c.hi[0] >= ppc.c.lo[0]) ||
    Math.abs(lower.c.hi[1] - upper.c.hi[1]) > lower.axis.width * 0.001
  )
    return;
  return { mesh, ppc, lenses: [lower, upper] };
}

export function pairedPulseCarrier(
  { high, low }: IArmStrips,
  { identified, geometry, status, studio, board }: IClusterInput,
): IClusterFit | undefined {
  const guns = status.weapons.filter((w) => w.location === L.RIGHT_ARM);
  if (
    !identified ||
    status.issues ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    guns.some((g) => g.isRearMounted !== false) ||
    guns.map((g) => g.style).join('/') !== 'ppc.er.s2/pulse.s2/pulse.s2'
  )
    return;
  const a = observe(studio, high, true);
  const b = a && observe(board, low, false);
  if (!a || !b || !barrelAxesAgree(a.ppc.axis, b.ppc.axis)) return;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.get(b.ppc.root) !== a.ppc.root) return;
  const scale = b.ppc.axis.width / a.ppc.axis.width;
  const [x, y, z] = a.ppc.axis.frame.origin;
  const [u, v, w] = b.ppc.axis.frame.origin;
  const shift = w - z * scale;
  const size = a.ppc.axis.width;
  if (
    Math.abs(scale - 1) > 0.01 ||
    Math.hypot(x * scale - u, y * scale - v) > size * 0.001 ||
    Math.abs(shift) > size * 0.05
  )
    return;

  const arm = new Map<IRemoval, IRemoval>();
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  // All three measured barrels tie in the assembler. The first stock
  // weapon must still occupy the long outboard tube on both prints.
  const barrel = {
    ...b.ppc.root,
    supportAxis: b.ppc.axis,
    stockSocketOrder: 1 as const,
  };
  arm.set(b.ppc.root, barrel);
  boardAxes.set(barrel, b.ppc.axis);
  for (const [i, { root, c, faces, axis }] of b.lenses.entries()) {
    const source = a.lenses[i];
    if (
      pairs.get(root) !== source.root ||
      Math.abs(c.hi[1] - source.c.hi[1] * scale) > size * 0.001
    )
      return;
    // Register the print using the independently measured PPC, then ray
    // each original laser into its own surviving board support. Preserve
    // the exposed studio length there and disclose the resulting shift.
    const { frame, width, height, reach } = source.axis;
    const [cx, cy, cz] = frame.origin;
    const projected: IBarrelAxis = {
      frame: { ...frame, origin: [cx * scale, cy * scale, cz * scale + shift] },
      width: width * scale,
      height: height * scale,
      reach: reach * scale,
    };
    const seated = offsetContact(b.mesh, c, faces, projected, 1);
    if (!seated || !barrelAxesAgree(seated, axis)) return;
    const backing = armBacking(low.surfaces, seated);
    const coverShift = projected.reach - seated.reach;
    if (
      backing === undefined ||
      Math.abs(backing - seated.reach) > width * 0.001 ||
      !(coverShift > 0 && coverShift < width * 0.16)
    )
      return;
    const lens = { ...root, coverShift };
    const fit = inboardFit(lens, { ...source.root, axis: projected });
    if (!fit?.board.axis) return;
    arm.set(root, lens);
    boardAxes.set(lens, fit.board.axis);
  }
  return {
    high: {
      ...high,
      removals: high.removals.map((r) =>
        r === a.ppc.root
          ? { ...r, axis: a.ppc.axis, stockSocketOrder: 1 as const }
          : r,
      ),
    },
    low: { ...low, removals: low.removals.map((r) => arm.get(r) ?? r) },
    boardAxes,
  };
}
