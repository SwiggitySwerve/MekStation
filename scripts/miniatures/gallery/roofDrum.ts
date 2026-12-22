/**
 * A circular launcher can be welded into the raised casing behind the glass.
 * Follow the six closed pockets independently, leaving the web in place.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { loopArea } from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { IStripMesh, galleryEyes } from './stripMesh';
import type {
  IWell,
  IWellGraph,
  IWellPatch,
  traceRim,
} from './stripWellsPatch';

import { panelLoops, panelTopology } from './chestWells';
import { weldedOutline } from './launcherOutline';
import { frontFace } from './stripCandidates';
import { onCenterRoof } from './stripCenterRoof';
import { LIP_TOLERANCE, plates, wellGraph, wellsOnPlane } from './stripWells';
import { closePlate, wellDepthFits } from './stripWellsPatch';

type Eye = ReturnType<typeof galleryEyes>['eye'];
type Plane = ReturnType<typeof plates>[number];

/** A casing can meet a bore at an edge. Only replace the disk whose own
 * oriented boundary closes exactly against a hole in the untouched web. */
const boreRim: typeof traceRim = (data, plane, well) => {
  const { mesh, points, incident } = data;
  const { faces, depth, vertices, mouth } = well;
  if (
    [...faces].some(
      (f) =>
        mesh.protectedFaces.has(f) || mesh.shellByTriangle[f] !== plane.shell,
    )
  )
    return;
  const [rim, extra] = panelLoops(data, faces);
  if (!rim || extra || faces.size !== 2 * vertices.size + rim.length - 2)
    return;
  if (
    rim.some(
      (v) =>
        Math.abs(points[v].y - plane.d) > depth * 0.001 ||
        incident[v].some((f) => mesh.protectedFaces.has(f)),
    )
  )
    return;
  const radius = Math.max(...rim.map((v) => points[v].distanceTo(mouth)));
  if (!wellDepthFits(depth, radius)) return;
  const hit = frontFace(mesh, undefined, mouth.x, mouth.z, 1);
  if (
    hit.triangle === undefined ||
    !faces.has(hit.triangle) ||
    Math.abs(plane.d - depth - hit.depth) > depth * 0.01
  )
    return;
  const area = -loopArea(rim, (v) => [points[v].x, points[v].z]);
  if (area > 0) return { rim, area };
};

/** The coarse mesh may stretch a mouth into the neighboring rim. Each
 * tube still needs a distinct circular floor and the original depth. */
function floorRing(data: IWellGraph, plane: Plane, w: IWell) {
  const { corners } = panelTopology(data);
  const faces = new Set(
    [...w.faces].filter((f) =>
      corners(f).every(
        (v) => Math.abs(data.points[v].y - plane.d + w.depth) < w.depth * 0.001,
      ),
    ),
  );
  const [ring, other] = panelLoops(data, faces);
  return ring && !other ? ring : undefined;
}

function drum(
  data: IWellGraph,
  plane: Plane,
  height: number,
  eye: Eye,
): IWellPatch | undefined {
  const { mesh, points, incident } = data;
  const { normal, d, shell } = plane;
  const { corners } = panelTopology(data);
  const web = new Set(
    mesh.shells[shell].triangles.filter((f) =>
      corners(f).every(
        (v) => Math.abs(points[v].y - d) < height * LIP_TOLERANCE,
      ),
    ),
  );
  if ([...web].some((f) => mesh.protectedFaces.has(f))) return;
  const [rim, ...holes] = panelLoops(data, web);
  if (!rim || rim.length < 8) return;
  const bounds = new Box3().setFromPoints(rim.map((v) => points[v]));
  if (
    !onCenterRoof(
      {
        kind: 'shell',
        shell,
        lo: bounds.min.toArray(),
        hi: bounds.max.toArray(),
      },
      eye,
    )
  )
    return;
  const center = bounds.getCenter(new Vector3());
  const radii = rim.map((v) => points[v].distanceTo(center));
  const radius = Math.max(...radii);
  if (
    Math.min(...radii) < radius * 0.95 ||
    radius < height * 0.025 ||
    radius > height * 0.09
  )
    return;
  const mouths = holes.filter(
    (r) =>
      Math.abs(loopArea(r, (v) => [points[v].x, points[v].z])) >
      radius ** 2 * 0.000001,
  );
  if (mouths.length !== 6) return;
  const wells = wellsOnPlane(data, plane, height, 6, boreRim);
  if (!wells) return;
  const depth = wells[0].depth;
  for (const w of wells) {
    const r = w.mouth.distanceTo(center);
    if (r < radius * 0.55 || r > radius * 0.75) return;
    if (
      !mouths.some((m) => {
        const ring = w.rim,
          offset = ring.indexOf(m[0]);
        return (
          offset >= 0 &&
          m.length === ring.length &&
          m.every(
            (v, i) => v === ring[(offset + ring.length - i) % ring.length],
          )
        );
      })
    )
      return;
  }
  const floors = wells.map((w) => floorRing(data, plane, w));
  const rings = floors.filter((r): r is number[] => !!r);
  if (rings.length !== wells.length) return;
  const floor = weldedOutline(points, rim, rings, center, normal, radius * 2);
  if (!floor) return;
  const face =
    weldedOutline(
      points,
      rim,
      wells.map((w) => w.rim),
      center,
      normal,
      radius * 2,
    ) ?? floor;
  // The first concentric step defines the insert depth. The outside lip
  // extends farther forward and stays as the original protective shroud.
  const fringe = new Set(
    rim
      .flatMap((v) => incident[v])
      .flatMap(corners)
      .filter((v) => points[v].y > d + depth * 0.05),
  );
  const reach = Math.min(...[...fringe].map((v) => points[v].y - d));
  if (reach < depth * 0.25 || reach > depth || d + reach >= eye.lo[1]) return;
  let sides = 0;
  for (const v of fringe) {
    const p = points[v].clone().sub(center);
    const r = Math.hypot(p.x, p.z);
    if (
      r < radius * 0.95 ||
      r > radius * 1.3 ||
      incident[v].some((f) => mesh.protectedFaces.has(f))
    )
      return;
    if (p.y < reach + depth * 0.01)
      sides |= 1 << ((p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0));
  }
  if (sides !== 15) return;
  const closed = closePlate(data, plane, wells, bounds, 1);
  if (!closed) return;
  const origin = center.addScaledVector(normal, reach).toArray();
  return {
    ...closed,
    reach,
    face: { ...face, frame: { ...face.frame, origin } },
  };
}

export function roofDrum(
  mesh: IStripMesh,
  height: number,
  eye: Eye,
): IWellPatch | undefined {
  if (!eye.has) return;
  const data = wellGraph(mesh);
  let found: IWellPatch | undefined;
  for (const plane of plates(data, 1, height)) {
    if (
      plane.faces.length < 24 ||
      plane.normal.x ||
      plane.normal.z ||
      plane.d >= eye.lo[1]
    )
      continue;
    const rack = drum(data, plane, height, eye);
    if (!rack) continue;
    if (found) return;
    found = rack;
  }
  return found;
}
