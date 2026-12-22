/**
 * A sloped, recessed launcher can sit well behind a rigid quad's visor.
 * Measure the direction, six wells and raised perimeter independently in
 * both meshes. Keep the housing and close only the individual blind holes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import {
  liveEdges,
  loopArea,
  pointInLoop,
  traceLoops,
  type Uv2,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { ILauncherOutline } from './launcherOutline';
import type { IWell, IWellGraph } from './stripWellsPatch';
import type { IRemoval, IStripResult } from './types';

import { weldedOutline } from './launcherOutline';
import { layer, perimeter } from './rackLip';
import { distance } from './seats';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { plates, wellGraph, wellsOnPlane } from './stripWells';
import { closePlate } from './stripWellsPatch';

/** The raised bezel has two coplanar boundaries. Only the inner one
 * encloses usable space. Taking the outer hull puts the corners of a
 * rectangular replacement grid inside the artist's sloped armor. */
function opening(
  { mesh, points }: IWellGraph,
  faces: readonly number[],
  vertices: readonly number[],
  normal: Vector3,
  wells: readonly IWell[],
) {
  const onLip = new Set(vertices);
  const edges: [number, number][] = [];
  for (const f of faces) {
    const a = mesh.indices[3 * f],
      b = mesh.indices[3 * f + 1],
      c = mesh.indices[3 * f + 2];
    if (onLip.has(a) && onLip.has(b) && onLip.has(c))
      edges.push([a, b], [b, c], [c, a]);
  }
  const up = new Vector3(0, -normal.z, normal.y);
  const uv = (i: number): Uv2 => [points[i].x, points[i].dot(up)];
  const inner = traceLoops(liveEdges(edges).edges, uv).filter(
    (loop) =>
      loopArea(loop, uv) > 0 &&
      wells.every((w) => w.rim.every((i) => pointInLoop(uv(i), loop, uv))),
  );
  // weldedOutline takes a clockwise insert edge, opposite the hole.
  if (inner.length === 1) return inner[0].reverse();
}

function observe(body: IStripResult['surfaces']) {
  const mesh = stripMesh(body, G.Lower);
  const graph = wellGraph(mesh);
  const { points } = graph;
  const { height } = galleryBounds(body);
  const { eye } = galleryEyes(body, G.Lower);
  if (!eye.has || mesh.shells.length !== 1) return;
  const faces = mesh.shells[0].triangles.filter((f) =>
    [0, 1, 2].every((i) => {
      const p = points[mesh.indices[3 * f + i]];
      return p.y < 0 && p.z > eye.hi[2] && Math.abs(p.x) < height / 7;
    }),
  );
  const vertices = [
    ...new Set(
      faces.flatMap((f) => [0, 1, 2].map((i) => mesh.indices[3 * f + i])),
    ),
  ];
  const selected = new Set(faces);
  // Estimate whole-degree pitch hypotheses from the artist's flat triangles.
  // A wrong pitch cannot put all six mouths and their floors on two planes.
  const pitches = new Set(
    plates(graph, 1, height)
      .filter(
        (p) =>
          Math.abs(p.normal.x) < 0.005 &&
          p.normal.z > 0.1 &&
          p.normal.z < 0.6 &&
          p.faces.some((f) => selected.has(f)),
      )
      .map((p) =>
        Math.round((Math.atan2(p.normal.z, p.normal.y) * 180) / Math.PI),
      ),
  );
  const matches = [];
  for (const pitch of pitches) {
    const a = (pitch * Math.PI) / 180;
    const normal = new Vector3(0, Math.cos(a), Math.sin(a));
    const order = vertices
      .map((vertex) => ({ depth: normal.dot(points[vertex]), vertex }))
      .sort((a, b) => a.depth - b.depth);
    const floor = layer(order, height);
    if (!floor) continue;
    const plane = { normal, shell: 0, faces, d: floor.depth };
    const wells = wellsOnPlane(graph, plane, height, 6);
    if (!wells) continue;
    const bounds = new Box3().setFromPoints(
      wells.flatMap((w) => w.rim.map((v) => points[v])),
    );
    if (bounds.min.x >= 0 || bounds.max.x <= 0) continue;
    const depth = wells[0].depth;
    const lip = layer(
      order.filter(
        (p) =>
          p.depth > plane.d + depth * 0.15 &&
          p.depth < plane.d + depth * 2.5 &&
          points[p.vertex].z >= bounds.min.z - depth * 2,
      ),
      height,
    );
    if (!lip) continue;
    const inner = opening(graph, faces, lip.vertices, normal, wells);
    if (!inner) continue;
    const measure = (rim: readonly number[]) =>
      weldedOutline(
        points,
        rim,
        wells.map((w) => w.rim),
        normal.clone().multiplyScalar(lip.depth),
        normal,
        height * 0.15,
      );
    const face = measure(inner);
    const housing = measure(perimeter(points, lip.vertices, normal));
    if (!face?.wells || face.wells.length !== 6 || !housing) continue;
    const closed = closePlate(graph, plane, wells, bounds, 1);
    if (!closed) continue;
    const edits = new StripEdits(mesh);
    if (!edits.closeWells(closed.removed, closed.patch, closed.support))
      continue;
    matches.push({
      body: edits.apply(body),
      face,
      housing,
      closed,
      reach: lip.depth - plane.d,
    });
  }
  if (matches.length === 1) return matches[0];
}

function agrees(high: ILauncherOutline, low: ILauncherOutline) {
  const { wells, outline, frame } = high;
  if (
    !wells ||
    !low.wells ||
    outline.length !== low.outline.length ||
    distance(frame.origin, low.frame.origin) > 0.01 * high.height ||
    distance(frame.forward, low.frame.forward) > 0.01
  )
    return false;
  if (
    outline.some(
      ([x, z]) =>
        !low.outline.some(
          ([u, v]) => Math.hypot(x - u, z - v) < high.width * 0.005,
        ),
    )
  )
    return false;
  // The board's top opening may retain only four corners. Require one real
  // aperture per studio cell and the complete triangular pattern.
  const rows = wells.slice().sort((a, b) => a.z - b.z);
  const radius = Math.max(...rows.map((w) => w.radius));
  if (
    rows.some((w) => w.radius < 0.95 * radius) ||
    rows[2].z - rows[0].z > radius * 0.1 ||
    rows[4].z - rows[3].z > radius * 0.1 ||
    rows[3].z - rows[2].z < 2 * radius ||
    rows[5].z - rows[4].z < 2 * radius
  )
    return false;
  return wells.every(({ x, z, radius }) =>
    low.wells!.some(
      (b) =>
        Math.hypot(b.x - x, b.z - z) < radius * 0.25 &&
        b.radius >= radius * 0.6 &&
        b.radius <= radius * 1.1,
    ),
  );
}

export interface IRoofRack {
  readonly body: IStripResult['surfaces'];
  readonly housing: ILauncherOutline;
  readonly rack: IRemoval;
}

export function pairedRoofRack(
  high: IStripResult['surfaces'],
  low: IStripResult['surfaces'],
  location: MechLocation,
): { high: IRoofRack; low: IRoofRack } | undefined {
  const a = observe(high),
    b = a && observe(low);
  if (
    !a ||
    !b ||
    !agrees(a.face, b.face) ||
    !agrees(a.housing, b.housing) ||
    Math.abs(a.reach - b.reach) > 0.01 * a.reach
  )
    return;
  const mounted = ({ body, closed, reach }: typeof a) => {
    const { center, width, height } = closed;
    const rack: IRemoval = {
      location,
      rear: false,
      kind: 'wells',
      openings: 6,
      center,
      width,
      height,
      reach,
      face: a.face,
      removedTriangles: closed.removed.length,
      capTriangles: closed.patch.indices.length / 3,
    };
    return { body, rack, housing: a.housing };
  };
  return { high: mounted(a), low: mounted(b) };
}
