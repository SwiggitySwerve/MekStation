/**
 * A welded rack may still have a complete, local front plate. Keep a thin
 * strip of its real edge and put the replacement on the original tube floors.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type {
  IWell,
  IWellGraph,
  IWellPatch,
  IWellPlane,
} from './stripWellsPatch';

import { crosses } from '../mounts/checks';
import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { observeCappedRack } from './cappedRack';
import { weldedOutline } from './launcherOutline';
import { touches } from './repairFragments';
import { shellTree } from './stripShellGeometry';
import { diskRim, patchSurface } from './stripWellsPatch';
import { supportingPoint } from './stripWellsSupport';

/** A badge or fastener can be supported by the web alone. The arm
 * supporting the rack can also cross its edge. Any part in the recess
 * must contact the original, untouched casing independently. */
function keepsSupports(
  { mesh }: IWellGraph,
  shell: number,
  bounds: Box3,
  edited: ReadonlySet<number>,
) {
  const neighbors = mesh.shells.filter(
    (part) => part.id !== shell && touches(bounds, mesh, part.triangles),
  );
  if (!neighbors.length) return true;
  const retained = shellTree(
    mesh,
    shell,
    mesh.shells[shell].triangles.filter((t) => !edited.has(t)),
  );
  return neighbors.every((part) => crosses(retained, shellTree(mesh, part.id)));
}

/** On an exposed sleeve, recessing a new wall through the existing one
 * would split the casing. Shorten its original side walls instead. The
 * front disk must be the entire selection, down to the last triangle. */
function exposedEnd(
  data: IWellGraph,
  { normal, shell }: IWellPlane,
  rim: readonly number[],
  wells: readonly IWell[],
  disk: ReadonlySet<number>,
  pivot: Vector3,
  closed: IWellPatch,
): IWellPatch | undefined {
  const { mesh, points } = data;
  const face = weldedOutline(
    points,
    rim,
    wells.map((w) => w.rim),
    pivot,
    normal,
    Math.max(closed.width, closed.height),
  );
  if (!face) return;
  // Put the plane two weld tolerances behind the deepest floor so no
  // individual bore remains as a separate hole in the cut.
  const deepest = Math.max(...wells.map((w) => w.depth));
  const tolerance = deepest * 0.001;
  const reach = deepest + 2 * tolerance;
  const lower = (p: Vector3) => p.clone().addScaledVector(normal, -reach);
  const box = new Box3()
    .setFromPoints(rim.flatMap((v) => [points[v], lower(points[v])]))
    .expandByScalar(tolerance * 6);
  const center = lower(pivot).toArray();
  try {
    const trim = trimProtrusion(mesh, {
      shell,
      plane: { point: center, normal: normal.toArray() },
      box: { lo: box.min.toArray(), hi: box.max.toArray() },
      tolerance,
    });
    if (
      trim.caps.length !== 1 ||
      trim.caps[0].loops !== 1 ||
      trim.pieces.filter((p) => p.removed).length !== 1 ||
      trim.removed.length !== disk.size ||
      !trim.removed.every((f) => disk.has(f)) ||
      !trim.clipped.every((f) =>
        [0, 1, 2].some((j) => rim.includes(mesh.indices[3 * f + j])),
      ) ||
      !closed.support.every((f) => disk.has(f) || trim.clipped.includes(f)) ||
      !keepsSupports(data, shell, box, new Set([...disk, ...trim.clipped]))
    )
      return;
    return { ...closed, center, reach, face, trim, removed: trim.removed };
  } catch (error) {
    if (!isTrimError(error)) throw error;
  }
}

/** A complete bank must be an intact disk including the web between
 * wells. A cavity under a larger body panel only receives individual caps. */
export function weldedSocket(
  data: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  closed: IWellPatch,
  sign: number,
): IWellPatch | undefined {
  // Four wells may establish a cover, never a cut through a painted panel.
  const cover = wells.length === 4;
  if (!cover && wells.length < 6) return;
  const { mesh } = data;
  const { normal, d, shell } = plane;
  const reach = Math.min(...wells.map((w) => w.depth));
  const tolerance = reach * 0.005;
  const points = data.points;
  const drops = new Set(closed.removed);
  const support = new Set<number>();
  const material = mesh.materialByTriangle[closed.support[0]];
  if (!material) return;
  const mixed = closed.support.some(
    (f) => mesh.materialByTriangle[f] !== material,
  );
  if (!cover && mixed) return;
  const atLip = (i: number) =>
    Math.abs(normal.dot(points[mesh.indices[i]]) - d) < tolerance;
  for (const f of mesh.shells[shell].triangles) {
    const i = 3 * f;
    if (atLip(i) && atLip(i + 1) && atLip(i + 2)) {
      if (!cover && mesh.materialByTriangle[f] !== material) return;
      drops.add(f);
    }
  }
  const rim = diskRim(data, plane, drops, tolerance, support);
  if (
    rim?.some(
      (v) => !wells.some((w) => points[v].distanceTo(w.mouth) < 2.5 * reach),
    )
  )
    return;
  if (cover) return observeCappedRack(data, plane, wells, closed, rim, support);
  if (!rim) return;
  const pivot = new Vector3(...closed.center);
  pivot.addScaledVector(normal, d - normal.dot(pivot));
  const exposed = [...support].every((f) =>
    [0, 1, 2].some(
      (j) => normal.dot(points[mesh.indices[3 * f + j]]) < d - reach,
    ),
  );
  if (exposed) return exposedEnd(data, plane, rim, wells, drops, pivot, closed);
  if (
    ![...support].every((f) =>
      [0, 1, 2].some(
        (j) => normal.dot(points[mesh.indices[3 * f + j]]) > d + tolerance,
      ),
    )
  )
    return;
  return insetSocket(data, plane, wells, closed, sign, {
    rim,
    drops,
    support,
    reach,
  });
}

/** Place the measured insert wholly inside a retained casing. The caller
 * owns the selection of the disk and the depth available behind it. */
export function insetSocket(
  data: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  closed: Pick<IWellPatch, 'center' | 'width' | 'height'> & {
    readonly patch: Pick<IWellPatch['patch'], 'material'>;
  },
  sign: number,
  {
    rim,
    drops,
    support,
    reach,
  }: {
    readonly rim: readonly number[];
    readonly drops: ReadonlySet<number>;
    readonly support: Set<number>;
    readonly reach: number;
  },
): IWellPatch | undefined {
  const { normal, d, shell } = plane;
  const tolerance = reach * 0.005;
  const points = data.points.slice();
  // Honor the measured majority around the mouths, including paint seams.
  const material = closed.patch.material;
  const pivot = new Vector3(...closed.center);
  pivot.addScaledVector(normal, d - normal.dot(pivot));
  // The narrow ledge keeps the new walls apart from the original armor,
  // even when the rack ends flush with the end of a shoulder.
  const bounds = new Box3();
  const lip = rim.map((v) => {
    bounds.expandByPoint(points[v]);
    const p = points[v].clone().lerp(pivot, 0.035);
    p.addScaledVector(normal, d - normal.dot(p));
    return points.push(p) - 1;
  });
  const face = weldedOutline(
    points,
    lip,
    wells.map((w) => w.rim),
    pivot,
    normal,
    Math.max(closed.width, closed.height),
  );
  if (!face) return;
  const lower = (p: Vector3) => p.clone().addScaledVector(normal, -reach);
  const floor = lip.map((v) => {
    const p = lower(points[v]);
    bounds.expandByPoint(p);
    return points.push(p) - 1;
  });
  if (!keepsSupports(data, shell, bounds, drops)) return;
  const middle = points.push(lower(pivot)) - 1;
  const caps: [number, number, number][] = [];
  for (const [i, a] of rim.entries()) {
    const j = (i + 1) % rim.length,
      b = rim[j],
      c = lip[j],
      e = lip[i],
      f = floor[i],
      g = floor[j];
    const u = points[f].clone().sub(points[middle]),
      v = points[g].clone().sub(points[middle]);
    if (u.cross(v).dot(normal) <= tolerance ** 2) return;
    caps.push([a, b, c], [a, c, e], [e, c, g], [e, g, f], [f, g, middle]);
  }
  const graph = { ...data, points };
  const center = supportingPoint(
    graph,
    { ...plane, d: d - reach },
    wells.map((w) => ({ mouth: lower(w.mouth), depth: reach })),
    bounds,
    sign,
    drops,
    caps,
    support,
  );
  if (!center) return;
  return {
    ...closed,
    center,
    face,
    reach,
    removed: [...drops],
    support: [...support],
    patch: patchSurface(graph, material, caps),
  };
}
