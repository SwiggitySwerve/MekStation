/**
 * A flush laser on a single casting can leave a cylindrical recess in a
 * square end plate. Recover the roll from its corners and the aim from its
 * rim. The floor of the recess slopes across the bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { StripEdits } from './stripMesh';
import type { IWellGraph, IWellPlane } from './stripWellsPatch';
import type { IRemoval } from './types';

import { coversCircle, section, type Face } from './barrelSections';
import { panelTopology } from './chestWells';
import { plateRoll } from './pods';
import { basin } from './stripWells';
import { diskRim, patchSurface, traceRim } from './stripWellsPatch';
import { supportingPoint } from './stripWellsSupport';

function endPlate(
  { points, mesh, incident }: IWellGraph,
  tip: Vector3,
  forward: Vector3,
  radius: number,
) {
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const corners = new Map<number, { x: number; z: number; depth: number }>();
  const shoulder = new Map<number, number>();
  for (const [v, point] of points.entries()) {
    if (point.distanceToSquared(tip) > (3 * radius) ** 2) continue;
    const p = point.clone().sub(tip);
    const x = p.dot(right),
      z = p.dot(up),
      depth = -p.dot(forward);
    const r = Math.hypot(x, z) / radius;
    if (
      r < 1.7 ||
      r > 2.8 ||
      !incident[v].every((f) => mesh.materialByTriangle[f] === M.Weapon)
    )
      continue;
    const key = Number(x > 0) + 2 * Number(z > 0);
    if (depth > radius * 0.4 && depth < radius)
      shoulder.set(key, Math.min(shoulder.get(key) ?? Infinity, depth));
    if (Math.abs(depth) > radius * 0.035) continue;
    const prev = corners.get(key);
    if (!prev || depth < prev.depth) corners.set(key, { x, z, depth });
  }
  if (corners.size !== 4 || shoulder.size !== 4) return;
  const outline = [0, 1, 3, 2].map((k) => {
    const { x, z } = corners.get(k)!;
    return [x, z] as const;
  });
  const roll = plateRoll(outline);
  for (const [x, z] of outline) {
    const across = Math.abs(x * Math.cos(roll) + z * Math.sin(roll));
    const rise = Math.abs(z * Math.cos(roll) - x * Math.sin(roll));
    if (
      Math.abs(across - rise) > 0.13 * radius ||
      across < radius * 1.4 ||
      across > radius * 1.8
    )
      return;
  }
  const reach = Math.min(...shoulder.values());
  if (Math.max(...shoulder.values()) - reach > 0.025 * radius) return;
  return {
    reach,
    up: up
      .multiplyScalar(Math.cos(roll))
      .addScaledVector(right, -Math.sin(roll)),
  };
}

interface IOpticalSocket {
  readonly flatFloor?: true;
  readonly origin: Vector3;
  readonly forward: Vector3;
  readonly up: Vector3;
  readonly reach: number;
  readonly radius: number;
  readonly well: Pick<NonNullable<ReturnType<typeof basin>>, 'faces' | 'depth'>;
  readonly rim: readonly number[];
  readonly plane: IWellPlane;
}

export interface IArmSocket extends IOpticalSocket {
  readonly well: NonNullable<ReturnType<typeof basin>>;
}

export function recessedSocket(
  graph: IWellGraph,
  plane: IWellPlane,
  seeds: Iterable<number>,
  height: number,
): IArmSocket | undefined {
  const { points, mesh } = graph;
  const { corners } = panelTopology(graph);
  const seen = new Set<number>();
  let match: IArmSocket | undefined;
  for (const seed of seeds) {
    if (
      seen.has(seed) ||
      plane.d - plane.normal.dot(points[seed]) < height * 0.0001
    )
      continue;
    const well = basin(graph, plane, seed, seen, height, height * 0.0001);
    if (
      !well ||
      well.depth < height * 0.025 ||
      [...well.faces].some((f) => mesh.materialByTriangle[f] !== M.Weapon)
    )
      continue;
    const traced = traceRim(graph, plane, well);
    if (!traced || traced.rim.length < 8) continue;
    const { rim, area } = traced;
    const radius = Math.sqrt(area / Math.PI);
    if (well.depth < 1.6 * radius || well.depth > 2.6 * radius) continue;
    const lip = rim.map((i) => points[i]);
    const origin = new Box3().setFromPoints(lip).getCenter(new Vector3());
    const forward = new Vector3();
    for (const [i, p] of lip.entries()) {
      forward.add(
        p
          .clone()
          .sub(origin)
          .cross(lip[(i + 1) % lip.length].clone().sub(origin)),
      );
    }
    forward.normalize();
    if (forward.distanceTo(plane.normal) > 0.01) continue;
    const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
    const right = forward.clone().cross(up);
    const local = lip.map((p) => p.clone().sub(origin));
    if (
      local.some(
        (p) =>
          Math.abs(p.dot(forward)) > radius * 0.005 ||
          Math.abs(p.length() - radius) > radius * 0.07,
      ) ||
      !coversCircle(
        local.map((p) => Math.atan2(p.dot(up), p.dot(right))),
        Math.PI / 4,
      )
    )
      continue;
    const bore = [...well.faces].map((f): Face => {
      const [a, b, c] = corners(f);
      return [points[a], points[b], points[c]];
    });
    const aligned = [0.2, 0.75].every((f) => {
      const cross = section(
        bore,
        forward,
        forward.dot(origin) - f * well.depth,
        right,
        up,
      );
      return (
        cross &&
        Math.abs(cross.width - 2 * radius) < 0.15 * radius &&
        Math.abs(cross.height - 2 * radius) < 0.15 * radius &&
        Math.hypot(cross.x - origin.dot(right), cross.z - origin.dot(up)) <
          0.12 * radius
      );
    });
    if (!aligned) continue;
    const plate = endPlate(graph, origin, forward, radius);
    if (!plate) continue;
    if (match) return;
    match = { origin, forward, ...plate, radius, well, rim, plane };
  }
  return match;
}

/** Retain the complete rolled bezel. Close the old tube with a shallow
 * dish down to the shoulder of the bezel. Its center carries the plug
 * and the replacement muzzle terminates on the original rim. */
export function capSocket(
  graph: IWellGraph,
  edits: StripEdits,
  location: L,
  socket: IArmSocket,
): IRemoval | undefined {
  const { plane, well, radius } = socket;
  const support = new Set<number>();
  if (!diskRim(graph, plane, well.faces, radius * 0.01, support)) return;
  return fillSocket(graph, edits, location, socket, support);
}

/** Once the caller has verified the exact disk and backing edges, place
 * the dish on the bore axis and check the entire patch for intersections. */
export function fillSocket(
  graph: IWellGraph,
  edits: StripEdits,
  location: L,
  {
    origin,
    forward,
    up,
    radius,
    well,
    rim,
    reach,
    plane,
    flatFloor,
  }: IOpticalSocket,
  support: Set<number>,
): IRemoval | undefined {
  const heel = origin.clone().addScaledVector(forward, -reach);
  const points = [...graph.points, heel];
  const center = points.length - 1;
  // A sloped lip can hide the replacement's lower half behind a cone.
  // Keep the floor halfway between the inscribed housing and the rim,
  // following the original perimeter in transverse projection.
  const floor = flatFloor
    ? rim.map((i) => {
        const radial = points[i].clone().sub(origin).projectOnPlane(forward);
        const p = radial.multiplyScalar((1 + Math.SQRT1_2) / 2).add(heel);
        return points.push(p) - 1;
      })
    : rim;
  const caps: [number, number, number][] = [];
  for (const [i, v] of floor.entries()) {
    const j = (i + 1) % floor.length;
    caps.push([v, floor[j], center]);
    if (flatFloor) caps.push([rim[i], rim[j], floor[j]], [rim[i], floor[j], v]);
  }
  const bounds = new Box3().setFromPoints(rim.map((i) => points[i]));
  const data = { ...graph, points };
  if (
    !supportingPoint(
      data,
      { ...plane, normal: forward, d: heel.dot(forward) },
      [{ mouth: heel, depth: well.depth }],
      bounds,
      1,
      well.faces,
      caps,
      support,
    )
  )
    return;
  const patch = patchSurface(data, M.Frame, caps);
  if (!edits.closeWells([...well.faces], patch, [...support])) return;
  const width = radius * Math.SQRT2;
  return {
    location,
    rear: false,
    kind: 'wells',
    center: heel.toArray(),
    width,
    height: width,
    reach,
    axis: {
      frame: {
        origin: origin.toArray(),
        forward: forward.toArray(),
        up: up.toArray(),
        scale: 1,
      },
      width,
      height: width,
      reach,
    },
    removedTriangles: well.faces.size,
    capTriangles: caps.length,
  };
}
