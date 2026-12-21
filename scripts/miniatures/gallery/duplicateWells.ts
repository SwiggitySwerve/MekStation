/**
 * A removable plate may repeat the same wells molded into its backing.
 * Prove both sets on the current mesh, then cap only the blind pockets.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { loopArea } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh } from './stripMesh';
import type { IWellGraph, IWellPatch } from './stripWellsPatch';
import type { IRemoval } from './types';

import { printedFaces, printedInsert } from './printedInsert';
import { webBorder } from './slopedBankWeb';
import { frontFace } from './stripCandidates';
import { wellsOnPlane } from './stripWells';
import { closePlate, wellDepthFits } from './stripWellsPatch';

/** The coarse version can lose part of its lip. All five recesses and
 * the raised edge must still agree with the same detailed insert. */
function measuredRim(mesh: IStripMesh, root: IRemoval, face: ILauncherOutline) {
  const { frame, width, height, outline, wells } = face;
  if (
    !wells ||
    wells.length !== root.openings ||
    face.ramp ||
    face.projected ||
    !isPodProfile(face) ||
    frame.forward[1] < 0.95
  )
    return;
  const probe = printedInsert(mesh, root, face);
  if (
    !probe ||
    probe.corners.length < outline.length / 2 ||
    probe.bounds.width < width * 0.8 ||
    probe.bounds.height < height * 0.8 ||
    wells.some((w) => w.extension || !probe.open(w))
  )
    return;
  const faces = printedFaces(mesh, root);
  if (!faces) return;
  const normal = new Vector3(...frame.forward);
  const d = normal.dot(new Vector3(...frame.origin));
  const rise = faces.reduce(
    (max, triangle) => Math.max(max, ...triangle.map((p) => normal.dot(p) - d)),
    0,
  );
  if (wells.every((w) => rise > w.radius / 4 && rise < w.radius / 2))
    return { normal, d, rise, wells };
}

export function duplicateWells(
  original: IStripMesh,
  graph: IWellGraph,
  height: number,
  root: IRemoval,
  face: ILauncherOutline,
): { patch: IWellPatch; rise: number } | undefined {
  const rim = measuredRim(original, root, face);
  if (!rim) return;
  const { normal, d, rise, wells } = rim;
  const { mesh, points } = graph;
  const mouths = wells.map((w) => applyFrame(face.frame, [w.x, 0, w.z]));
  const backing = mouths.map(([x, , z]) => frontFace(mesh, undefined, x, z, 1));
  const shell = backing[0]?.shell;
  if (shell === undefined || backing.some((h) => h.shell !== shell)) return;
  const tolerance = height * 0.000002;
  // On a shared chest plane, exclude the other half before following
  // the local web. The arm insert has its own supporting shell.
  const onLip = (v: number) => Math.abs(normal.dot(points[v]) - d) < tolerance;
  const faces = mesh.shells[shell].triangles.filter((t) =>
    [0, 1, 2].every((j) => {
      const v = mesh.indices[t * 3 + j];
      return (
        onLip(v) && Math.abs(points[v].x - face.frame.origin[0]) < face.width
      );
    }),
  );
  const plane = { shell, normal, d, faces };
  const pockets = wellsOnPlane(
    graph,
    plane,
    height,
    wells.length,
    (data, plane, part) => {
      const rim = webBorder(data, plane, part.faces, onLip);
      if (!rim) return;
      const area = loopArea(rim, (v) => [points[v].x, -points[v].z]) / normal.y;
      if (wellDepthFits(part.depth, Math.sqrt(area / Math.PI)))
        return { rim, area };
    },
  );
  if (!pockets) return;
  // Closure evidence comes from the retained mesh too. Never cover an
  // unrelated vent or infer a hidden opening from its opposite neighbor.
  for (const [i, [x, y, z]] of mouths.entries()) {
    const radius = wells[i].radius;
    const found = pockets.filter(
      (p) => p.mouth.distanceTo(new Vector3(x, y, z)) < radius / 2,
    );
    if (
      found.length !== 1 ||
      Math.abs((y - backing[i].depth) * normal.y - found[0].depth) > tolerance
    )
      return;
  }
  const bounds = new Box3().setFromPoints(
    pockets.flatMap((w) => w.rim.map((v) => points[v])),
  );
  const patch = closePlate(graph, plane, pockets, bounds, 1);
  if (patch) return { patch, rise };
}
