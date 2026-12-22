/**
 * A tube column can be part of the supporting breastplate. Identify its
 * lip from the surviving corners and all four actual blind holes. Only
 * the interiors of the holes are replaced, leaving the surround intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh, StripEdits } from './stripMesh';
import type { IWell, IWellGraph, IWellPlane } from './stripWellsPatch';
import type { IRemoval } from './types';

import { observeCappedRack } from './cappedRack';
import { weldedOutline } from './launcherOutline';
import { distance } from './seats';
import { plates, wellGraph, wellsOnPlane } from './stripWells';
import { closePlate } from './stripWellsPatch';

/** Use the adjacent insert only to search for corners. All dimensions,
 * the firing direction and the four bores come from this column. */
function columnLip(
  { mesh, points }: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  bounds: Box3,
  adjacent: ILauncherOutline,
) {
  const { normal, d } = plane;
  const center = bounds.getCenter(new Vector3());
  center.addScaledVector(normal, d - center.dot(normal));
  const { width, frame } = adjacent;
  if (distance(normal.toArray(), frame.forward) > 0.001) return;
  const at = { ...frame, origin: center.toArray() };
  const region = new Set<number>();
  for (const t of mesh.shells[plane.shell].triangles)
    for (let i = 0; i < 3; i++) {
      const v = mesh.indices[3 * t + i];
      if (
        Math.abs(normal.dot(points[v]) - d) < width * 0.001 &&
        bounds.distanceToPoint(points[v]) < width / 2
      )
        region.add(v);
    }
  const rim: number[] = [];
  for (const [x, z] of adjacent.outline) {
    const goal = new Vector3(...applyFrame(at, [x, 0, z]));
    const matches = [...region].filter(
      (v) => points[v].distanceTo(goal) < width * 0.025,
    );
    // Paint seams can represent a corner twice at the same position.
    if (!matches.length) continue;
    if (
      matches.some(
        (v) => points[v].distanceTo(points[matches[0]]) > width * 0.001,
      )
    )
      return;
    rim.push(matches[0]);
  }
  if (rim.length < 7 || new Set(rim).size !== rim.length) return;
  return weldedOutline(
    points,
    rim.reverse(),
    wells.map((w) => w.rim),
    center,
    normal,
    adjacent.height,
  );
}

export function closeBatteryColumn(
  mesh: IStripMesh,
  edits: StripEdits,
  height: number,
  support: number,
  neighbor: IRemoval,
  template: ILauncherOutline,
): IRemoval | undefined {
  const graph = wellGraph(mesh);
  const matches = plates(graph, 1, height).flatMap((plane) => {
    if (plane.shell !== support) return [];
    const wells = wellsOnPlane(graph, plane, height, 4);
    if (!wells) return [];
    const bounds = new Box3().setFromPoints(
      wells.flatMap((w) => w.rim.map((v) => graph.points[v])),
    );
    const center = bounds.getCenter(new Vector3());
    const outward =
      Math.sign(neighbor.center[0]) * (center.x - neighbor.center[0]);
    if (
      outward < template.width ||
      outward > 1.5 * template.width ||
      Math.abs(center.y - neighbor.center[1]) > template.width ||
      Math.abs(center.z - neighbor.center[2]) > template.height / 2
    )
      return [];
    return [{ plane, wells, bounds }];
  });
  if (matches.length !== 1) return;
  const { plane, wells, bounds } = matches[0];
  const face = columnLip(graph, plane, wells, bounds, template);
  if (!face) return;
  const closed =
    closePlate(graph, plane, wells, bounds, 1) ??
    closePlate(graph, plane, wells, bounds, 1, true);
  if (
    !closed ||
    !edits.closeWells(closed.removed, closed.patch, closed.support)
  )
    return;
  const observed = observeCappedRack(
    graph,
    plane,
    wells,
    closed,
    undefined,
    new Set(closed.support),
  );
  if (!observed?.cappedRack) return;
  const { width, height: h, center } = closed;
  return {
    location: neighbor.location,
    kind: 'wells',
    rear: false,
    openings: 4,
    width,
    height: h,
    center,
    removedTriangles: closed.removed.length,
    capTriangles: closed.patch.indices.length / 3,
    face,
    cappedRack: observed.cappedRack,
  };
}
