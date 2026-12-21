/**
 * A sloping five-tube insert recessed beside the cockpit. The stepped
 * lips have a common normal and five separate blind floors. The coarse
 * mesh may lose the flat web but must preserve every original pocket.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from './launcherOutline';
import type { IWellGraph, IWellPlane, IWell } from './stripWellsPatch';
import type { IRemoval, IStripResult } from './types';

import { panelTopology } from './chestWells';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { plates, wellGraph, wellPockets } from './stripWells';
import { diskRim } from './stripWellsPatch';
import { insetSocket } from './weldedSocket';
import { oneBank } from './wellPattern';

interface IBank extends Pick<IWellPlane, 'normal' | 'd'> {
  readonly box: Box3;
  readonly depth: number;
}

export const splitRackWarning = removalShortfall(
  { location: L.LEFT_TORSO, rear: false, openings: 5 },
  0,
  1,
);

/** Identify the web AND its parallel, recessed floor independently of
 * the stock name. Neither the armor surround nor a floor alone suffices. */
function chestBank(data: IWellGraph, height: number): IBank | undefined {
  const { corners } = panelTopology(data);
  const planes = plates(data, 1, height).filter(
    (p) => p.normal.y > 0.9 && p.normal.z > 0.05 && p.faces.length >= 10,
  );
  const candidates: IBank[] = [];
  for (const p of planes) {
    // A detached shoulder guard can have two parallel planes too.
    // This panel is welded to the torso that crosses the centerline.
    if (data.mesh.shells[p.shell].hi[0] <= 0) continue;
    const box = new Box3().setFromPoints(
      p.faces.flatMap((t) => corners(t).map((v) => data.points[v])),
    );
    const { min, max } = box;
    const span = box.getSize(new Vector3());
    if (
      max.x >= -height * 0.08 ||
      min.y <= 0 ||
      min.z <= height * 0.55 ||
      max.z >= height * 0.85 ||
      span.x < height * 0.035 ||
      span.z < height * 0.05 ||
      Math.max(span.x, span.z) >= height * 0.12
    )
      continue;
    for (const floor of planes) {
      const depth = p.d - floor.d;
      if (
        floor.shell !== p.shell ||
        depth <= height * 0.005 ||
        depth >= height * 0.03 ||
        p.normal.dot(floor.normal) < 0.99999
      )
        continue;
      if (
        floor.faces.every((t) =>
          corners(t).every((i) => {
            const v = data.points[i];
            return v.x >= min.x && v.x <= max.x && v.z >= min.z && v.z <= max.z;
          }),
        )
      )
        candidates.push({ normal: p.normal, d: p.d, box, depth });
    }
  }
  if (candidates.length === 1) return candidates[0];
}

/** A simplified mouth may be triangular. Shoot through each studio
 * center and require a unique still-open recess at the original depth. */
function exposes(
  data: IWellGraph,
  bank: IBank,
  wells: readonly IWell[],
  face: ILauncherOutline,
) {
  if (
    face.wells?.length !== 5 ||
    face.wells.filter((w) => w.x < 0).length !== 2
  )
    return false;
  const remaining = new Set(wells);
  for (const { x, z, radius } of face.wells) {
    const center = new Vector3(...applyFrame(face.frame, [x, 0, z]));
    const { triangle, depth } = frontFace(
      data.mesh,
      undefined,
      center.x,
      center.z,
      1,
    );
    if (triangle === undefined) return false;
    const well = wells.find((w) => w.faces.has(triangle));
    if (
      !well ||
      !remaining.delete(well) ||
      well.mouth.distanceTo(center) > radius * 0.25 ||
      bank.d - bank.normal.dot(center.setY(depth)) < well.depth * 0.7
    )
      return false;
  }
  return !remaining.size;
}

function cut(
  source: IStripResult,
  data: IWellGraph,
  bank: IBank,
  height: number,
  reference?: ILauncherOutline,
) {
  const { mesh, points } = data;
  const { normal, d, box, depth } = bank;
  const { x, z } = box.getCenter(new Vector3());
  const { shell } = frontFace(mesh, undefined, x, z, 1);
  if (shell === undefined) return;
  const { corners } = panelTopology(data);
  const bounds = box.clone().expandByScalar(depth * 0.4);
  // The stepped studio lips differ by less than a twentieth of a bore
  // depth. Coarsening can pull individual rim vertices into the bevel.
  const tolerance = depth * (reference ? 0.125 : 0.04);
  const faces = mesh.shells[shell].triangles.filter((f) =>
    corners(f).every(
      (i) =>
        bounds.containsPoint(points[i]) &&
        Math.abs(normal.dot(points[i]) - d) < tolerance,
    ),
  );
  const plane = { normal, d, shell, faces };
  const wells = wellPockets(data, plane, height, 5, tolerance);
  if (
    !wells ||
    !oneBank(wells) ||
    wells.some((w) => Math.abs(w.depth - depth) > depth * 0.04)
  )
    return;
  const drops = new Set([...faces, ...wells.flatMap((w) => [...w.faces])]);
  const support = new Set<number>();
  const rim = diskRim(data, plane, drops, tolerance, support);
  if (!rim) return;
  const border = new Box3().setFromPoints(rim.map((v) => points[v]));
  const size = border.getSize(new Vector3());
  const closed = {
    center: border.getCenter(new Vector3()).toArray(),
    width: size.x,
    height: size.z,
    patch: { material: mesh.materialByTriangle[faces[0]] },
  };
  const fit = insetSocket(data, plane, wells, closed, 1, {
    rim,
    drops,
    support,
    reach: Math.min(...wells.map((w) => w.depth)) / 4,
  });
  if (!fit?.face || !exposes(data, bank, wells, reference ?? fit.face)) return;
  const edits = new StripEdits(mesh);
  if (!edits.closeWells(fit.removed, fit.patch, fit.support)) return;
  const surfaces = edits.apply(source.surfaces);
  if (stripMesh(surfaces, G.Upper).shells.length !== mesh.shells.length) return;
  const root: IRemoval = {
    kind: 'wells',
    location: L.LEFT_TORSO,
    rear: false,
    openings: 5,
    center: fit.center,
    face: fit.face,
    reach: fit.reach,
    width: fit.width,
    height: fit.height,
    removedTriangles: fit.removed.length,
    capTriangles: fit.patch.indices.length / 3,
  };
  const strip = {
    surfaces,
    removals: [...source.removals, root],
    warnings: source.warnings.filter((w) => w !== splitRackWarning),
  };
  return { strip, root, face: fit.face };
}

export function splitArmRack(
  high: IStripResult,
  low: IStripResult,
):
  | {
      readonly high: IStripResult;
      readonly low: IStripResult;
      readonly confirmed: ReadonlySet<IRemoval>;
    }
  | undefined {
  const data = wellGraph(stripMesh(high.surfaces, G.Upper));
  const { height } = galleryBounds(high.surfaces);
  const bank = chestBank(data, height);
  if (!bank) return;
  const a = cut(high, data, bank, height);
  if (!a) return;
  const b = cut(
    low,
    wellGraph(stripMesh(low.surfaces, G.Upper)),
    bank,
    height,
    a.face,
  );
  if (!b) return;
  return { high: a.strip, low: b.strip, confirmed: new Set([b.root]) };
}
