/**
 * A vertical row can follow a sloped chin before turning level at the
 * visor. Unfold a copy for lip measurement and restore each mouth in 3D.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  isPodProfile,
  podBounds,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { IStripMesh } from './stripMesh';

import { panelLoops, panelTopology } from './chestWells';
import { launcherOutline, type ILauncherOutline } from './launcherOutline';
import { printedShell } from './printedInsert';
import { distance } from './seats';
import { launcherPlate } from './stripLaunchers';
import { plates, wellGraph } from './stripWells';

interface IFold {
  readonly grade: number;
  readonly bend: number;
}

interface IRow extends IFold {
  readonly flat: IStripMesh;
}

/** Four parallel blind floors establish the grade. A chamfer has no such
 * array of separate closed disks. The frontmost point fixes the bend. */
function fold(
  mesh: IStripMesh,
  height: number,
  openings: number,
): IFold | undefined {
  const [part, other] = mesh.shells;
  if (
    !part ||
    other ||
    !launcherPlate(
      mesh,
      { kind: 'shell', shell: part.id, lo: part.lo, hi: part.hi },
      1,
      height,
      openings,
    )
  )
    return;
  const graph = wellGraph(mesh);
  const { corners } = panelTopology(graph);
  const planes = plates(graph, 1, height).filter(({ normal, d }) => {
    if (Math.abs(normal.x) > 0.001 || normal.z >= -0.1) return false;
    const floor = new Set(
      part.triangles.filter((t) =>
        corners(t).every(
          (v) => Math.abs(normal.dot(graph.points[v]) - d) < height * 0.00005,
        ),
      ),
    );
    return panelLoops(graph, floor).length === openings - 1;
  });
  if (planes.length !== 1) return;
  const [{ normal, d }] = planes;
  const grade = -normal.z / normal.y;
  const depth = graph.points.reduce(
    (front, p) => Math.max(front, normal.dot(p)),
    -Infinity,
  );
  const bend = (part.hi[1] - depth / normal.y) / grade;
  if (depth <= d || bend <= part.lo[2] || bend >= part.hi[2]) return;
  return { grade, bend };
}

export function unfoldChin(
  mesh: IStripMesh,
  height: number,
  openings: number,
): IRow | undefined {
  const measured = fold(mesh, height, openings);
  if (!measured) return;
  const { grade, bend } = measured;
  const positions = mesh.positions.slice();
  for (let i = 1; i < positions.length; i += 3)
    positions[i] -= grade * Math.min(positions[i + 1] - bend, 0);
  return { flat: { ...mesh, positions }, grade, bend };
}

export function chinRackLip(
  studio: IRow,
  board: IRow,
  openings: number,
): ILauncherOutline | undefined {
  const { grade, bend } = studio;
  const lip = launcherOutline(studio.flat, 0, 1, openings);
  if (
    !lip?.wells ||
    lip.wells.length !== openings ||
    lip.ramp ||
    lip.projected ||
    lip.frame.forward[1] < 0.9999 ||
    !isPodProfile(lip)
  )
    return;
  const [x0, y0, z0] = lip.frame.origin;
  // A ray can still reach an off-center blind floor. The cut row's
  // original bounds must agree before reusing the studio profile.
  const [high] = studio.flat.shells,
    [low] = board.flat.shells;
  const tolerance = lip.width * 0.01;
  if (
    z0 >= bend ||
    distance(high.lo, low.lo) > tolerance ||
    distance(high.hi, low.hi) > tolerance ||
    Math.abs(grade - board.grade) * lip.height > tolerance ||
    Math.abs(bend - board.bend) > tolerance
  )
    return;
  // Each independent shell must have a real, visible floor at all five
  // centers. Decimation need not leave a complete second outline.
  const a = printedShell(studio.flat, 0, lip),
    b = printedShell(board.flat, 0, lip);
  if (
    lip.wells.filter((w) => z0 + w.z > bend).length !== 1 ||
    lip.wells.some(
      (w) =>
        w.extension ||
        Math.abs(w.x) > w.radius / 4 ||
        !a.open(w) ||
        !b.open(w) ||
        Math.abs(a.depth(w.x, w.z) - b.depth(w.x, w.z)) > w.radius / 4,
    )
  )
    return;
  const world = (x: number, z: number): FrameVec3 => [
    x0 + x,
    y0 + Math.min(0, z0 + z - bend) * grade,
    z0 + z,
  ];
  const forward = new Vector3(0, 1, -grade).normalize();
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const frame = {
    origin: world(0, 0),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const local = invertFrame(frame);
  const point = (x: number, z: number) => {
    const [a, , b] = applyFrame(local, world(x, z));
    return [a, b] as const;
  };
  const outline = lip.outline.map(([x, z]) => point(x, z));
  const wells = lip.wells.map((w) => {
    const [x, z] = point(w.x, w.z);
    // The last opening sits under the visor edge. Allow for the shorter
    // projected clearance in this angled frame.
    return {
      x,
      z,
      radius: Math.min(w.radius, 0.99 * rimClearance(outline, x, z)),
    };
  });
  const { width, height } = podBounds(outline);
  const face = {
    frame,
    outline,
    wells,
    width,
    height,
    ramp: { grade, bend: point(0, bend - z0)[1] },
  };
  if (isPodProfile(face)) return face;
}
