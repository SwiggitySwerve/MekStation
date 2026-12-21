/**
 * The wrist casting has two bores on a rolled plate and a smaller,
 * separately recessed optic on the outer step. Confirm all three on
 * each arm of both meshes before closing any of the openings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IWell, IWellGraph, IWellPlane } from './stripWellsPatch';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  frontArmPair,
  supportedArmRoots,
  type IArmStrips,
} from './armBatteryProof';
import { pairedBarrel } from './barrels';
import { panelTopology } from './chestWells';
import { pairedBoardSocket } from './pods';
import { capSocket } from './recessedArmSocket';
import { pairedRemovals } from './registration';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import {
  plates,
  wellGraph,
  wellPockets,
  wellsOnPlane,
  LIP_TOLERANCE,
} from './stripWells';
import { closePlate, diskRim } from './stripWellsPatch';
import { insetSocket } from './weldedSocket';

const missing = batteryArms.flatMap((location) =>
  [0, 2].map((openings) =>
    removalShortfall({ location, rear: false, openings }, 0, 1),
  ),
);

function bounds({ points }: IWellGraph, wells: readonly IWell[]) {
  return new Box3().setFromPoints(
    wells.flatMap((w) => w.rim.map((i) => points[i])),
  );
}

/** The painted wrist face crosses several materials. Recover its entire
 * coplanar web and require a single disk before sinking a new floor to
 * the original depth. Never cut around just the two visible circles. */
function rack(
  graph: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  height: number,
) {
  const closed = closePlate(graph, plane, wells, bounds(graph, wells), 1);
  if (!closed) return;
  const { mesh, points } = graph;
  const { corners } = panelTopology(graph);
  const drops = new Set(closed.removed),
    support = new Set<number>();
  const tolerance = height * LIP_TOLERANCE;
  for (const face of mesh.shells[plane.shell].triangles)
    if (
      corners(face).every(
        (i) => Math.abs(plane.normal.dot(points[i]) - plane.d) < tolerance,
      )
    )
      drops.add(face);
  const rim = diskRim(graph, plane, drops, tolerance, support);
  if (!rim) return;
  const reach = Math.min(...wells.map((w) => w.depth));
  return insetSocket(graph, plane, wells, closed, 1, {
    rim,
    drops,
    support,
    reach,
  });
}

/** Measure the step behind a flush optic. Require at least three vertices
 * on its dominant backing plane and reject equally backed shoulders. */
function backing(distances: readonly number[], radius: number) {
  const steps = distances.filter((d) => d > radius * 0.5 && d < radius);
  const count = steps.map(
    (d) => steps.filter((x) => Math.abs(d - x) < radius * 0.003).length,
  );
  const best = Math.max(...count);
  if (best < 3) return;
  const candidates = steps.filter((_, i) => count[i] === best);
  if (Math.max(...candidates) - Math.min(...candidates) < radius * 0.02)
    return Math.min(...candidates);
}

function optic(
  graph: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  height: number,
  sign: number,
) {
  const { mesh, points } = graph;
  const { normal: forward, shell } = plane;
  const [top, bottom] = wells
    .map((w) => bounds(graph, [w]).getCenter(new Vector3()))
    .sort((a, b) => b.z - a.z);
  const radius = Math.sqrt(wells[0].area / Math.PI);
  const step = top.distanceTo(bottom);
  const up = top.clone().sub(bottom).projectOnPlane(forward).normalize();
  if (
    step < 2.1 * radius ||
    step > 2.7 * radius ||
    sign * up.x >= -0.2 ||
    up.z < 0.85
  )
    return;
  const right = forward.clone().cross(up),
    middle = top.lerp(bottom, 0.5);
  const field = points.filter((p) => {
    const v = p.clone().sub(middle);
    return (
      sign * right.dot(v) > 2.5 * radius &&
      Math.abs(up.dot(v)) < 1.4 * radius &&
      forward.dot(v) > -6 * radius
    );
  });
  const d = Math.max(...field.map((p) => forward.dot(p)));
  if (plane.d - d < 3 * radius || plane.d - d > 4.5 * radius) return;
  const { corners } = panelTopology(graph);
  const faces = mesh.shells[shell].triangles.filter((f) =>
    corners(f).every(
      (i) => Math.abs(forward.dot(points[i]) - d) < radius * 0.03,
    ),
  );
  const lip = { shell, normal: forward, d, faces };
  const [well] = wellPockets(graph, lip, height, 1, radius * 0.006) ?? [];
  if (!well || well.rim.length < 8) return;
  const origin = bounds(graph, [well]).getCenter(new Vector3());
  const delta = origin.clone().sub(middle);
  const r = Math.sqrt(well.area / Math.PI);
  if (
    r < radius * 0.6 ||
    r > radius * 0.8 ||
    well.depth < 1.8 * r ||
    well.depth > 2.5 * r ||
    Math.abs(delta.dot(up)) > radius * 0.15 ||
    sign * delta.dot(right) < 3 * radius ||
    sign * delta.dot(right) > 4 * radius ||
    well.rim.some((i) => Math.abs(points[i].distanceTo(origin) - r) > 0.08 * r)
  )
    return;
  const reach = backing(
    field.map((p) => d - forward.dot(p)),
    r,
  );
  if (!reach) return;
  return {
    origin,
    forward,
    up,
    radius: r,
    well,
    reach,
    rim: well.rim,
    plane: lip,
  };
}

function inspect({ surfaces, warnings, removals }: IStripResult) {
  if (
    removals.some((r) => batteryArms.includes(r.location)) ||
    !missing.every((w) => warnings.includes(w))
  )
    return;
  const { height } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const graph = wellGraph(mesh),
    edits = new StripEdits(mesh);
  const panels = plates(graph, 1, height);
  const roots: IRemoval[] = [];
  for (const location of batteryArms) {
    const sign = location === L.LEFT_ARM ? -1 : 1;
    const candidates = panels.flatMap((plane) => {
      const { normal } = plane;
      if (
        normal.x * sign <= 0 ||
        normal.z >= 0 ||
        normal.y < 0.9 ||
        plane.area < height ** 2 * 0.002
      )
        return [];
      const wells = wellsOnPlane(graph, plane, height, 2);
      if (
        !wells ||
        wells.some((w) => sign * w.mouth.x < height * 0.25 || w.mouth.y <= 0)
      )
        return [];
      return [{ plane, wells }];
    });
    if (candidates.length !== 1) return;
    const [{ plane, wells }] = candidates;
    const socket = optic(graph, plane, wells, height, sign);
    if (!socket) return;
    const lens = capSocket(graph, edits, location, socket);
    const fit = rack(graph, plane, wells, height);
    if (
      !lens ||
      !fit?.face?.wells ||
      fit.face.wells.length !== 2 ||
      !edits.closeWells(fit.removed, fit.patch, fit.support)
    )
      return;
    roots.push(lens, {
      kind: 'wells',
      location,
      rear: false,
      openings: 2,
      center: fit.center,
      face: fit.face,
      reach: fit.reach,
      width: fit.width,
      height: fit.height,
      removedTriangles: fit.removed.length,
      capTriangles: fit.patch.indices.length / 3,
    });
  }
  const strip = {
    surfaces: edits.apply(surfaces),
    removals: [...removals, ...roots],
    warnings: warnings.filter((w) => !missing.includes(w)),
  };
  if (supportedArmRoots(strip, [2, 2])) return strip;
}

export function pairedRolledArmPorts(
  base: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid) return;
  const styles = frontArmPair(status);
  if (styles?.[0] !== 'laser.s2' || styles[1] !== 'missile.srm.s1.r2') return;
  const high = inspect(base.high);
  const low = high && inspect(base.low);
  if (!high || !low) return;
  const arms = (strip: IStripResult) =>
    strip.removals.filter((r) => batteryArms.includes(r.location));
  const pairs = pairedRemovals(arms(high), arms(low));
  if (pairs.size !== 4) return;
  for (const [b, a] of pairs) {
    if (
      a.openings ? pairedBoardSocket(b, a).face !== a.face : !pairedBarrel(b, a)
    )
      return;
  }
  return { high, low };
}
