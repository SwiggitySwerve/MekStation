/**
 * A pair of welded, deep hexagonal banks can share one front plane and
 * still have separate casings. Follow the intact hexagonal floors out to
 * their own rims. Decimation can merge a mouth with the adjacent bolt.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatScene } from './seatProjection';
import type { IProtrusion } from './stripCandidates';
import type { IStripMesh, StripEdits, galleryEyes } from './stripMesh';
import type { IWellGraph, IWellPlane, IWell } from './stripWellsPatch';
import type { IRemoval } from './types';

import { cantedChestPair } from './chestBanks';
import { weldedOutline } from './launcherOutline';
import {
  distance,
  makeSeat,
  patches,
  seatContact,
  type IChoice,
} from './seats';
import { plates, wellGraph } from './stripWells';
import { closePlate, diskRim } from './stripWellsPatch';

interface IHexWell extends IWell {
  readonly floor: readonly number[];
}
type Plane = ReturnType<typeof plates>[number];
type Eye = ReturnType<typeof galleryEyes>['eye'];
type Accepts = (bounds: Pick<IProtrusion, 'lo' | 'hi'>) => boolean;

function corners({ mesh }: IWellGraph, f: number) {
  return [
    mesh.indices[3 * f],
    mesh.indices[3 * f + 1],
    mesh.indices[3 * f + 2],
  ];
}

/** Every component must be a flat hexagon and have a single ring of
 * side walls. The ring must reach the same lip all the way around. */
function bankWells(data: IWellGraph, plane: Plane, height: number) {
  const { points, incident } = data;
  const { normal, d } = plane;
  const remaining = new Set(plane.faces);
  const wells: IHexWell[] = [];
  let reach = 0;
  for (const first of remaining) {
    const disk = new Set([first]);
    for (const f of disk) {
      remaining.delete(f);
      for (const v of corners(data, f))
        for (const neighbor of incident[v])
          if (remaining.has(neighbor)) disk.add(neighbor);
    }
    if (disk.size !== 4) return;
    const floor = diskRim(data, plane, disk, height * 0.00001);
    if (floor?.length !== 6) return;
    const faces = new Set(floor.flatMap((i) => incident[i]));
    if (faces.size !== 16) return;
    const extent =
      Math.max(
        ...[...faces].flatMap((f) =>
          corners(data, f).map((i) => normal.dot(points[i])),
        ),
      ) - d;
    reach ||= extent;
    if (reach <= 0 || Math.abs(reach - extent) > reach * 0.001) return;
    const rim = diskRim(data, { ...plane, d: d + reach }, faces, reach * 0.005);
    if (rim?.length !== 6) return;
    const center = floor
      .reduce((sum, i) => sum.add(points[i]), new Vector3())
      .multiplyScalar(1 / 6);
    const radii = floor.map((i) => points[i].distanceTo(center));
    const edges = floor.map((i, j) =>
      points[i].distanceTo(points[floor[(j + 1) % floor.length]]),
    );
    const radius = Math.max(...radii);
    if (
      Math.min(...radii, ...edges) < radius * 0.99 ||
      Math.max(...edges) > radius * 1.01 ||
      reach < radius * 4 ||
      reach > radius * 5
    )
      return;
    const area = floor.reduce((sum, i, j) => {
      const u = points[i].clone().sub(center);
      const v = points[floor[(j + 1) % floor.length]].clone().sub(center);
      return sum + u.cross(v).length() / 2;
    }, 0);
    const mouth = center.addScaledVector(normal, reach);
    if (rim.some((i) => points[i].distanceTo(mouth) > radius * 1.5)) return;
    wells.push({
      floor,
      mouth,
      depth: reach,
      rim,
      vertices: new Set(floor),
      faces,
      area,
    });
  }
  const areas = wells.map((w) => w.area);
  if (Math.min(...areas) < 0.98 * Math.max(...areas)) return;
  return wells;
}

/** The hole interiors and the web between them must describe one disk
 * on each side. Use the smallest surrounding raised edge as the new face. */
function bank(
  data: IWellGraph,
  plane: IWellPlane,
  wells: readonly IHexWell[],
  sign: number,
  eye: Eye,
  accepts: Accepts,
) {
  const { normal, d, shell } = plane;
  const { mesh, points } = data;
  const disk = new Set(wells.flatMap((w) => [...w.faces]));
  const depth = wells[0].depth;
  for (const f of mesh.shells[shell].triangles) {
    if (
      corners(data, f).every(
        (i) =>
          sign * points[i].x > 0 &&
          Math.abs(normal.dot(points[i]) - d) < depth * 0.001,
      )
    )
      disk.add(f);
  }
  const support = new Set<number>();
  const rim = diskRim(data, plane, disk, depth * 0.005, support);
  if (!rim) return;
  const edge = sign < 0 ? -eye.lo[0] : eye.hi[0];
  if (rim.some((i) => sign * points[i].x <= edge || points[i].z <= eye.hi[2]))
    return;
  const border = new Set([...support].flatMap((f) => corners(data, f)));
  const steps = [...border]
    .map((i) => points[i])
    .filter((p) => normal.dot(p) - d > depth * 0.005);
  const reach = Math.min(...steps.map((p) => normal.dot(p) - d));
  if (reach >= depth / 2) return;
  // Require a shared lip on opposite edges. An isolated bolt or one
  // raised rail cannot establish a common depth for the entire plate.
  const rimPoints = steps.filter(
    (p) => normal.dot(p) - d - reach < depth * 0.001,
  );
  const span = new Box3().setFromPoints(rimPoints);
  const bounds = new Box3().setFromPoints(
    wells.flatMap((w) => w.rim.map((i) => points[i])),
  );
  if (
    rimPoints.length < 4 ||
    span.min.x > bounds.min.x ||
    span.max.x < bounds.max.x ||
    span.min.z > bounds.min.z ||
    span.max.z < bounds.max.z
  )
    return;
  if (!accepts({ lo: bounds.min.toArray(), hi: bounds.max.toArray() })) return;
  const cap = closePlate(data, plane, wells, bounds, 1);
  if (!cap) return;
  const center = new Vector3(...cap.center);
  center.addScaledVector(normal, d + reach - normal.dot(center));
  const face = weldedOutline(
    points,
    rim,
    wells.map((w) => w.floor),
    center,
    normal,
    Math.max(cap.width, cap.height),
  );
  if (!face?.wells) return;
  return { cap, face, reach };
}

export function deepRacks(
  mesh: IStripMesh,
  edits: StripEdits,
  eye: Eye,
  height: number,
  expected: number,
  leftAccepts: Accepts,
  rightAccepts: Accepts,
): IRemoval[] {
  if (mesh.group !== G.Upper || !eye.has || expected < 6) return [];
  const data = wellGraph(mesh);
  // Each hexagonal floor uses four triangles and every requested tube
  // has to be present on both sides of this same shell.
  const groups = plates(data, 1, height).filter(
    (g) => g.faces.length === 8 * expected,
  );
  const candidates = groups.flatMap((g) => {
    const wells = bankWells(data, g, height);
    return wells ? [{ plane: { ...g, d: g.d + wells[0].depth }, wells }] : [];
  });
  if (candidates.length !== 1) return [];
  const { plane, wells } = candidates[0];
  const left = wells.filter((w) => w.mouth.x < 0),
    right = wells.filter((w) => w.mouth.x > 0);
  if (left.length !== expected || right.length !== expected) return [];
  const a = bank(data, plane, left, -1, eye, leftAccepts);
  const b = bank(data, plane, right, 1, eye, rightAccepts);
  if (!a || !b) return [];
  const racks = [a, b];
  // Submit both patches together. Neither bank may be removed alone.
  const caps = merge(racks.map((r) => r.cap.patch));
  if (
    caps.length !== 1 ||
    !edits.closeWells(
      racks.flatMap((r) => r.cap.removed),
      caps[0],
      racks.flatMap((r) => r.cap.support),
    )
  )
    return [];
  return racks.map(({ cap, face, reach }, i) => ({
    kind: 'wells',
    location: i === 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
    rear: false,
    openings: expected,
    center: cap.center,
    width: cap.width,
    height: cap.height,
    reach,
    face,
    removedTriangles: cap.removed.length,
    capTriangles: cap.patch.indices.length / 3,
  }));
}

function measuredRack(r: IRemoval): boolean {
  return (
    !r.rear &&
    (r.reach ?? 0) > 0 &&
    (r.openings ?? 0) >= 6 &&
    !r.face?.projected &&
    r.face?.wells?.length === r.openings
  );
}

/** Reserve separate contacts when both deep inserts survived the
 * independent measurement and pairing of the board and studio models. */
export function addRackNeighbors(
  scene: ISeatScene,
  paired: readonly IRemoval[],
  seats: ISeatHardpoint[],
  reference: readonly ISeatHardpoint[],
): void {
  const tilted = paired.filter(
    (r) =>
      r.kind === 'shell' &&
      measuredRack(r) &&
      r.face!.height > 1.5 * r.face!.width,
  );
  const banks = cantedChestPair(tilted)
    ? tilted
    : paired.filter((r) => r.kind === 'wells' && measuredRack(r));
  if (
    banks.length !== 2 ||
    banks[0].openings !== banks[1].openings ||
    !banks.some((b) => b.location === L.LEFT_TORSO) ||
    !banks.some((b) => b.location === L.RIGHT_TORSO)
  )
    return;
  for (const root of banks) addRackNeighbor(scene, root, seats, reference);
}

/** Place secondary fittings below high racks or outboard of tall chest
 * plates. Their axes remain unmeasured until their own sockets are found. */
function addRackNeighbor(
  scene: ISeatScene,
  root: IRemoval,
  seats: ISeatHardpoint[],
  reference: readonly ISeatHardpoint[],
): void {
  if (!root.face || !measuredRack(root)) return;
  const local = seats.filter(
    (s) => s.location === root.location && s.facing === HardpointFacing.FRONT,
  );
  if (local.length !== 1) return;
  const seat = local[0];
  const id = seat.id + '-2';
  const prior = reference.find((s) => s.id === id);
  const view = scene.view(false);
  const contact = seatContact(seat);
  if (distance(contact, root.center) > 1 / view.density) return;
  let best: IChoice | undefined;
  for (const p of patches(view, scene, root.location, [], seats, prior)) {
    if (root.kind === 'shell') {
      // An upward-splayed bank overhangs the lower breastplate. Keep a
      // half-radius of clearance beyond the rack's outboard edge and
      // stay on the adjacent armor of that same moving torso.
      const [x, y, z] = p.sample.at;
      const lateral = Math.abs(x) - Math.abs(root.center[0]);
      if (
        p.sample.section !== seat.section ||
        p.sample.group !== seat.group ||
        lateral < root.width * 0.75 ||
        lateral > root.width * 1.5 ||
        Math.abs(z - root.center[2]) > root.height / 2 ||
        y > root.center[1]
      )
        continue;
    } else if (p.sample.at[2] >= root.center[2] - root.face.height / 2)
      continue;
    if (!best || p.score > best.score) best = p;
  }
  if (best) seats.push(makeSeat(best, id));
}
