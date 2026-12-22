/**
 * A flat disk at the back of a bore survives reduction better than the
 * outer lip. Measure its actual circle and normal in each artist mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { IArmSocket } from './recessedArmSocket';
import type { IStripMesh } from './stripMesh';
import type { IWellGraph } from './stripWellsPatch';

import { coversCircle, roundRing } from './barrelSections';
import { panelTopology } from './chestWells';
import { frontFace } from './stripCandidates';
import { basin } from './stripWells';
import { traceRim } from './stripWellsPatch';

type Shell = IStripMesh['shells'][number];

interface IRoundFloor {
  readonly center: Vector3;
  readonly forward: Vector3;
  readonly up: Vector3;
  readonly right: Vector3;
  readonly d: number;
  readonly radius: number;
  readonly vertices: ReadonlySet<number>;
  readonly shell: Shell;
  readonly floor: ReadonlySet<number>;
}

/** The ray must see the interior of one planar floor. Follow its entire
 * connected surface, then check that no interior seam or hole is present. */
export function roundFloor(
  graph: IWellGraph,
  part: Shell,
  height: number,
): IRoundFloor | undefined {
  const { mesh, points, incident } = graph;
  const { lo, hi } = part;
  const { corners } = panelTopology(graph);
  const hit = frontFace(
    mesh,
    undefined,
    (lo[0] + hi[0]) / 2,
    (lo[2] + hi[2]) / 2,
    1,
  );
  if (hit.triangle === undefined || hit.shell === undefined) return;
  const [a, b, c] = corners(hit.triangle).map((i) => points[i]);
  const forward = Triangle.getNormal(a, b, c, new Vector3());
  if (forward.y < 0.999) return;
  const d = forward.dot(a),
    tolerance = height * 0.00005;
  const floor = new Set([hit.triangle]);
  for (const f of floor)
    for (const i of corners(f))
      for (const other of incident[i])
        if (
          corners(other).every(
            (j) => Math.abs(forward.dot(points[j]) - d) < tolerance,
          )
        )
          floor.add(other);
  const vertices = new Set([...floor].flatMap(corners));
  if (
    vertices.size < 4 ||
    floor.size !== vertices.size - 2 ||
    [...floor].some(
      (f) =>
        mesh.protectedFaces.has(f) || mesh.shellByTriangle[f] !== hit.shell,
    )
  )
    return;
  const ring = roundRing(
    [...vertices].map((i) => points[i]),
    Math.PI * 0.85,
  );
  if (!ring) return;
  const { x, z, radius } = ring;
  const center = new Vector3(
    x,
    (d - forward.x * x - forward.z * z) / forward.y,
    z,
  );
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const probe = frontFace(mesh, undefined, x, z, 1);
  if (
    probe.triangle === undefined ||
    !floor.has(probe.triangle) ||
    Math.abs(probe.depth - center.y) > tolerance
  )
    return;
  return {
    center,
    forward,
    up,
    right,
    d,
    radius,
    vertices,
    shell: mesh.shells[hit.shell],
    floor,
  };
}

/** Preserve the housing. Both ends of this blind socket are complete
 * rings. On the board a few lip vertices can collapse to the outer bevel,
 * but the independent floor must still be circular and centered. */
function socket(
  graph: IWellGraph,
  part: Shell,
  height: number,
  studio: boolean,
): IArmSocket | undefined {
  const disk = roundFloor(graph, part, height);
  if (!disk || disk.shell !== part) return;
  const { incident, points } = graph;
  const { corners } = panelTopology(graph);
  const { center, forward, up, right, d, radius, vertices } = disk;
  if (radius < height * 0.015 || radius > height * 0.03) return;
  const rings = new Set(
    [...vertices]
      .flatMap((i) => incident[i])
      .flatMap(corners)
      .filter((i) => !vertices.has(i)),
  );
  if (rings.size < 4) return;
  const depth = Math.max(...[...rings].map((i) => forward.dot(points[i]) - d));
  if (depth < radius * 0.95 || depth > radius * 1.1) return;
  const plane = { normal: forward, d: d + depth, shell: part.id };
  const well = basin(
    graph,
    plane,
    [...vertices][0],
    new Set(),
    height,
    radius * 0.005,
  );
  if (
    !well ||
    well.vertices.size !== vertices.size ||
    [...vertices].some((i) => !well.vertices.has(i))
  )
    return;
  const traced = traceRim(graph, plane, well);
  if (!traced || traced.rim.length !== rings.size) return;
  const { rim } = traced;
  const origin = center.clone().addScaledVector(forward, depth);
  const lip = rim.map((i) => points[i].clone().sub(origin));
  if (
    lip.some(
      (p) =>
        Math.abs(p.dot(forward)) > radius * 0.005 ||
        p.length() < 0.99 * radius ||
        p.length() > (studio ? 1.01 : 1.35) * radius,
    ) ||
    !coversCircle(
      lip.map((p) => Math.atan2(p.dot(up), p.dot(right))),
      studio ? Math.PI / 4 : Math.PI * 0.8,
    )
  )
    return;
  return { origin, forward, up, radius, well, rim, reach: depth / 2, plane };
}

export function forearmSocket(
  graph: IWellGraph,
  height: number,
  sign: number,
  studio: boolean,
): IArmSocket | undefined {
  const matches = graph.mesh.shells.flatMap((s) => {
    const { lo, hi } = s;
    if (
      sign * (sign > 0 ? lo[0] : hi[0]) < height * 0.2 ||
      lo[2] < height * 0.4 ||
      hi[1] < height * 0.25 ||
      hi[1] - lo[1] < height * 0.16
    )
      return [];
    const fit = socket(graph, s, height, studio);
    return fit ? [fit] : [];
  });
  if (matches.length === 1) return matches[0];
}
