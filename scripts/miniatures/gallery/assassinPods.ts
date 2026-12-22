/**
 * The ASN-21 print welds a five-bore pod into its right chest and a
 * two-bore pod into its left chest, both turned with the twisted torso.
 * Neither can be cut free of the adjacent chest wall. Keep both castings
 * as launcher housings: seat each plate on its rim, along its own face,
 * so a variant without that launcher closes the pod with a cover.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { IPodWell } from '@/components/gameplay/miniatureHierarchy/podProfile';

import {
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryPrint } from './selection';
import type { IStripMesh } from './stripMesh';

import { fitBlankPanel } from './blankPanel';
import { makeSeat } from './seats';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';
import { basin, LIP_TOLERANCE, plates, wellGraph } from './stripWells';

export interface IAssassinPod {
  readonly location: L;
  /** Middle of the face on the plane of its raised rim. */
  readonly center: FrameVec3;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  readonly width: number;
  readonly height: number;
  /** Rim height above the recessed face that holds the bores. */
  readonly rim: number;
  readonly depth: number;
  /** Bore mouths relative to the center, along right and up. */
  readonly wells: readonly IPodWell[];
}

const STOCK = 'assassin-asn-21';
const PODS = [
  { location: L.LEFT_TORSO, side: -1, style: 'missile.srm.s1.r2', bores: 2 },
  { location: L.RIGHT_TORSO, side: 1, style: 'missile.lrm.s1.r5', bores: 5 },
] as const;
const SECTIONS: Partial<Record<L, S>> = {
  [L.LEFT_TORSO]: S.LEFT_TORSO,
  [L.RIGHT_TORSO]: S.RIGHT_TORSO,
};

interface IBore {
  readonly mouth: Vector3;
  readonly depth: number;
  readonly radius: number;
}

/** Every bore of one pod, on any decimated fragment of its face. A plate
 * group can also span the opposite pod, so each mouth is placed itself. */
function bores(
  mesh: IStripMesh,
  height: number,
  floor: number,
  side: number,
): { bores: IBore[]; normal: Vector3 } | undefined {
  const graph = wellGraph(mesh);
  const { points, incident } = graph;
  const tolerance = height * LIP_TOLERANCE;
  const found: IBore[] = [],
    normals: Vector3[] = [];
  const inPod = (p: Vector3) =>
    side * p.x > 0.08 * height &&
    side * p.x < 0.16 * height &&
    p.z - floor > 0.68 * height &&
    p.z - floor < 0.8 * height;
  for (const plane of plates(graph, 1, height)) {
    if (plane.normal.y < 0.9) continue;
    const { normal, d } = plane;
    const seen = new Set<number>();
    let used = false;
    for (const f of plane.faces)
      for (let j = 0; j < 3; j++) {
        const v = mesh.indices[3 * f + j];
        if (Math.abs(normal.dot(points[v]) - d) >= tolerance) continue;
        for (const g of incident[v])
          for (let k = 3 * g; k < 3 * g + 3; k++) {
            const u = mesh.indices[k];
            if (seen.has(u) || normal.dot(points[u]) >= d - tolerance) continue;
            const well = basin(graph, plane, u, seen, height, tolerance);
            if (!well || !inPod(well.mouth)) continue;
            let radius = 0;
            const offset = new Vector3();
            for (const w of well.vertices) {
              offset.subVectors(points[w], well.mouth);
              offset.addScaledVector(normal, -offset.dot(normal));
              radius = Math.max(radius, offset.length());
            }
            // A plate behind the face takes the whole face as one basin.
            if (radius > 0.012 * height) continue;
            used = true;
            if (found.some((b) => b.mouth.distanceTo(well.mouth) < radius))
              continue;
            found.push({ mouth: well.mouth, depth: well.depth, radius });
          }
      }
    if (used) normals.push(normal);
  }
  if (!found.length) return;
  const normal = normals
    .reduce((sum, n) => sum.add(n), new Vector3())
    .normalize();
  if (normals.some((n) => n.dot(normal) < 0.999)) return;
  const depths = found.map((b) => b.depth);
  if (Math.min(...depths) < 0.95 * Math.max(...depths)) return;
  return { bores: found, normal };
}

interface IFace {
  readonly lo: [number, number];
  readonly hi: [number, number];
  readonly rim: number;
}

/** Look straight down the bores over a grid around the bank. The face is
 * the band from the floor of the bores to its rim. A rib or the raised
 * chest can continue past one edge; take the median of every scan line. */
function face(
  mesh: IStripMesh,
  origin: Vector3,
  axes: { right: Vector3; up: Vector3; normal: Vector3 },
  depth: number,
  height: number,
): IFace | undefined {
  const { right, up, normal } = axes;
  const reach = 0.1 * height,
    step = 0.002 * height;
  const p = mesh.positions,
    near: number[] = [];
  const offset = new Vector3();
  for (let t = 0; t < mesh.indices.length; t += 3)
    for (let j = 0; j < 3; j++) {
      offset.fromArray(p, 3 * mesh.indices[t + j]).sub(origin);
      if (
        Math.abs(offset.dot(right)) < 1.1 * reach &&
        Math.abs(offset.dot(up)) < 1.1 * reach &&
        Math.abs(offset.dot(normal)) < reach
      ) {
        near.push(t);
        break;
      }
    }
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  const ray = new Ray();
  const sample = (x: number, z: number) => {
    ray.origin
      .copy(origin)
      .addScaledVector(right, x)
      .addScaledVector(up, z)
      .addScaledVector(normal, reach);
    ray.direction.copy(normal).negate();
    let best = Infinity;
    for (const t of near) {
      a.fromArray(p, 3 * mesh.indices[t]);
      b.fromArray(p, 3 * mesh.indices[t + 1]);
      c.fromArray(p, 3 * mesh.indices[t + 2]);
      if (ray.intersectTriangle(a, b, c, false, hit))
        best = Math.min(best, hit.distanceTo(ray.origin));
    }
    return reach - best;
  };
  const inside = (h: number) => h >= -1.6 * depth && h <= depth;
  const n = Math.round(reach / step);
  const scan = (line: number, horizontal: boolean, dir: number) => {
    let last = 0;
    for (let i = 1; i <= n; i++) {
      const s = dir * i * step;
      if (!inside(horizontal ? sample(s, line) : sample(line, s))) break;
      last = s;
    }
    return last;
  };
  const median = (values: number[]) =>
    values.sort((x, y) => x - y)[Math.floor(values.length / 2)];
  const span = (horizontal: boolean, from: number, to: number) => {
    const lo: number[] = [],
      hi: number[] = [];
    for (let line = from; line <= to; line += step) {
      if (!inside(horizontal ? sample(0, line) : sample(line, 0))) continue;
      lo.push(scan(line, horizontal, -1));
      hi.push(scan(line, horizontal, 1));
    }
    if (lo.length < 5) return;
    return [median(lo), median(hi)] as const;
  };
  const rows = span(true, -0.02 * height, 0.02 * height);
  if (!rows) return;
  const cols = span(false, rows[0] * 0.6, rows[1] * 0.6);
  if (!cols) return;
  const across = span(true, cols[0] * 0.6, cols[1] * 0.6);
  if (!across) return;
  // A few rays near an edge can still graze the chest wall or the rib.
  // The rim is a border band; take a high percentile, not the maximum.
  const heights: number[] = [];
  for (let x = across[0]; x <= across[1]; x += step)
    for (let z = cols[0]; z <= cols[1]; z += step) heights.push(sample(x, z));
  heights.sort((x, y) => x - y);
  const rim = heights[Math.floor(0.9 * heights.length)];
  if (!(rim > 0 && rim <= depth)) return;
  return { lo: [across[0], cols[0]], hi: [across[1], cols[1]], rim };
}

function measure(
  surfaces: IGalleryPrint['studio']['strip']['surfaces'],
  side: number,
  expected: number,
) {
  const { height, floor } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper);
  const bank = bores(mesh, height, floor, side);
  if (!bank || bank.bores.length !== expected) return;
  const { normal } = bank;
  const up = new Vector3(0, 0, 1).projectOnPlane(normal).normalize();
  const right = normal.clone().cross(up);
  const origin = bank.bores
    .reduce((sum, b) => sum.add(b.mouth), new Vector3())
    .multiplyScalar(1 / expected);
  const depth = Math.max(...bank.bores.map((b) => b.depth));
  const measured = face(mesh, origin, { right, up, normal }, depth, height);
  return measured && { ...bank, ...measured, right, up, origin, depth, height };
}

export function pairedAssassinPods(
  print: IGalleryPrint,
): readonly IAssassinPod[] | undefined {
  if (print.stockId !== STOCK) return;
  const status = print.stock.find((s) => s.id === STOCK)?.status;
  if (!status || status.issues) return;
  const pods: IAssassinPod[] = [];
  for (const { location, side, style, bores: expected } of PODS) {
    const guns = status.weapons.filter((w) => w.location === location);
    const missing = removalShortfall(
      { location, rear: false, openings: expected },
      0,
      1,
    );
    if (
      guns.length !== 1 ||
      guns[0].style !== style ||
      guns[0].isRearMounted ||
      [print.studio, print.board].some(
        ({ strip }) =>
          !strip.warnings.includes(missing) ||
          strip.removals.some((r) => r.location === location),
      )
    )
      return;
    const high = measure(print.studio.strip.surfaces, side, expected);
    if (!high) return;
    // The board mesh loses most bore walls but keeps the same face and rim.
    const pitch = 0.004 * high.height;
    const board = stripMesh(print.board.strip.surfaces, G.Upper);
    const check = face(board, high.origin, high, high.depth, high.height);
    if (
      !check ||
      Math.abs(check.rim - high.rim) > high.depth / 4 ||
      [0, 1].some(
        (k) =>
          Math.abs(check.lo[k] - high.lo[k]) > pitch ||
          Math.abs(check.hi[k] - high.hi[k]) > pitch,
      )
    )
      return;
    const [x0, z0] = high.lo,
      [x1, z1] = high.hi;
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    const center = high.origin
      .clone()
      .addScaledVector(high.right, cx)
      .addScaledVector(high.up, cz)
      .addScaledVector(high.normal, high.rim);
    const width = x1 - x0,
      tall = z1 - z0;
    const wells = high.bores.map(({ mouth, radius }) => {
      const offset = mouth.clone().sub(center);
      const x = offset.dot(high.right),
        z = offset.dot(high.up);
      let room = Math.min(width / 2 - Math.abs(x), tall / 2 - Math.abs(z));
      for (const other of high.bores)
        if (other.mouth !== mouth)
          room = Math.min(room, other.mouth.distanceTo(mouth) / 2);
      return { x, z, radius: Math.min(radius, 0.99 * room) };
    });
    if (wells.some((w) => !(w.radius > 0))) return;
    pods.push({
      location,
      center: center.toArray(),
      forward: high.normal.toArray(),
      up: high.up.toArray(),
      width,
      height: tall,
      rim: high.rim,
      depth: high.depth,
      wells,
    });
  }
  return pods;
}

/** Stay just inside the rim so the plate walls never coincide with the
 * casing. Relief and backing follow fitBlankPanel; the backing reaches the
 * recessed face behind the rim. */
const INSET = 0.94;

export function fitAssassinPods(
  seats: readonly ISeatHardpoint[],
  pods?: readonly IAssassinPod[],
): readonly ISeatHardpoint[] {
  if (!pods) return seats;
  let changed = false;
  const fitted = seats.map((seat) => {
    const pod = pods.find((p) => p.location === seat.location);
    if (
      !pod ||
      seat.facing !== HardpointFacing.FRONT ||
      seat.group !== G.Upper ||
      seat.section !== SECTIONS[pod.location] ||
      seat.podFace ||
      seat.barrelFit ||
      seat.emptyCover ||
      seat.saddle ||
      seat.weaponLayouts
    )
      return seat;
    const { scale } = seat.anchor.rest;
    const placed = makeSeat(
      {
        score: 0,
        sample: { ...seat, at: pod.center, incidence: 1, pixel: 0 },
        forward: pod.forward,
        up: pod.up,
        scale,
      },
      seat.id,
    );
    const span = INSET * pod.width,
      rise = INSET * pod.height;
    const panel = fitBlankPanel(
      placed,
      span,
      rise,
      undefined,
      HEEL_INSET * scale + pod.rim,
    );
    const profile = {
      outline: [
        [-span / 2, -rise / 2],
        [span / 2, -rise / 2],
        [span / 2, rise / 2],
        [-span / 2, rise / 2],
      ].map(([x, z]) => [x / scale, z / scale] as const),
      wells: pod.wells.map((w) => ({
        x: w.x / scale,
        z: w.z / scale,
        radius: w.radius / scale,
      })),
    };
    changed = true;
    return { ...panel, podFace: { ...panel.podFace!, profile } };
  });
  return changed ? fitted : seats;
}
