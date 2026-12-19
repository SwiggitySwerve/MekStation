/**
 * Trim a baked protrusion off one shell of a fused print at a plane, and
 * close the cut with flat caps facing the removed side.
 *
 * Rules, in order:
 * - Welding. Corners at bitwise-equal float32 positions (with -0 = +0) are
 *   one point; the first id seen in triangle order names it. No distance
 *   welding: it depends on visiting order and can join separate features.
 *   An almost-touching seam therefore stays open and fails loudly.
 * - Plane. Signed distance is measured in float64 from the float32 corners.
 *   A corner within `tolerance` is on the plane (distance 0). Nothing moves:
 *   a cap is flat to within the tolerance, reported as `maxCapDeviation`.
 *   No crossing edge then has an endpoint within tolerance, so no clipped
 *   piece is a sliver thinner than the tolerance.
 * - Pieces. Corners strictly on the removal side join when a triangle holds
 *   both (vertex connectivity, as `enumerateShells`). A triangle with such a
 *   corner belongs to that piece. A flat patch of triangles lying in the
 *   plane joins a piece only when every outside edge borders that piece
 *   (the base of a separate barrel); otherwise it is the face left behind.
 * - Selection. The box is in source coordinates, or in plane coordinates
 *   (along `u`, along `v`, height along the normal, from the plane point)
 *   when a sloped face puts neighbours inside any world-aligned box.
 *   A piece is judged by its points (corners of its removable
 *   triangles and its cut points). All in the box: removed. None in the
 *   box: untouched, even if its bounds overlap the box. Some in, some out:
 *   the box cuts through it and the trim fails. So does an empty selection.
 * - Cut. A selected triangle crossing the plane keeps its part on the far
 *   side, clipped at the plane; one cut vertex per crossing edge is shared
 *   by both neighbours. Every other triangle is copied unchanged.
 * - Cap. The kept edges that bordered removed geometry, plus the clip
 *   chords, must form closed loops (`trimCap.ts`). Doubled boundary edges
 *   are used once, opposite pairs cancel, and both are counted.
 * - Irregular input. Collapsed triangles (fewer than three distinct
 *   points) take no part in edges or caps and are removed with their piece;
 *   zero-area triangles are otherwise ordinary. Both are counted.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import { connectedVertices } from '../articulation';
import {
  capLoops,
  liveEdges,
  planeFrame,
  traceLoops,
  type Uv,
} from './trimCap';
import {
  area2,
  cutPoint,
  joinCoplanarPatches,
  selectPieces,
  Side,
} from './trimPieces';
import {
  TrimError,
  TrimBoxFrame,
  TrimFailure,
  TrimMode,
  type ITrimCut,
  type ITrimMesh,
  type ITrimResult,
  type TrimVec,
} from './trimTypes';

enum Action {
  Keep,
  Remove,
  Clip,
}

function shellTriangles(mesh: ITrimMesh, cut: ITrimCut): readonly number[] {
  const shell = mesh.shells[cut.shell];
  if (shell?.id !== cut.shell)
    throw new TrimError(TrimFailure.Input, 'Unknown shell ' + cut.shell);
  const total = mesh.indices.length / 3;
  shell.triangles.forEach((t, i) => {
    if (!Number.isInteger(t) || t < 0 || t >= total)
      throw new TrimError(TrimFailure.Input, 'Shell triangle out of range');
    if (i && t <= shell.triangles[i - 1])
      throw new TrimError(TrimFailure.Input, 'Shell triangles must ascend');
  });
  const { lo, hi, frame } = cut.box;
  if (
    frame !== undefined &&
    frame !== TrimBoxFrame.World &&
    frame !== TrimBoxFrame.Plane
  )
    throw new TrimError(TrimFailure.Input, 'Unknown box frame ' + frame);
  for (let a = 0; a < 3; a++)
    if (!(lo[a] <= hi[a]) || !Number.isFinite(lo[a] + hi[a]))
      throw new TrimError(TrimFailure.Input, 'Selection box must be finite');
  return shell.triangles;
}

export function trimProtrusion(mesh: ITrimMesh, cut: ITrimCut): ITrimResult {
  const { positions: P, indices: I } = mesh;
  const frame = planeFrame(cut.plane.point, cut.plane.normal);
  const tris = shellTriangles(mesh, cut);
  const vertexCount = P.length / 3,
    total = I.length / 3;

  // Weld by exact position.
  const canon = new Int32Array(vertexCount).fill(-1);
  const byPoint = new Map<string, number>();
  const C = new Uint32Array(tris.length * 3);
  let welded = 0,
    largest = 0;
  tris.forEach((t, k) => {
    for (let c = 0; c < 3; c++) {
      const r = I[3 * t + c];
      if (r >= vertexCount)
        throw new TrimError(TrimFailure.Input, 'Index out of range');
      if (canon[r] < 0) {
        const key = `${P[3 * r]},${P[3 * r + 1]},${P[3 * r + 2]}`;
        const first = byPoint.get(key);
        if (first === undefined) {
          byPoint.set(key, r);
          canon[r] = r;
          for (let a = 0; a < 3; a++)
            largest = Math.max(largest, Math.abs(P[3 * r + a]));
        } else {
          canon[r] = first;
          welded++;
        }
      }
      C[3 * k + c] = canon[r];
    }
  });
  const tolerance = cut.tolerance ?? 1e-5 * Math.max(1, largest);
  if (!(tolerance >= 0))
    throw new TrimError(TrimFailure.Input, 'Tolerance must be non-negative');

  // Signed distances, snapped to the plane within tolerance.
  const [ox, oy, oz] = frame.origin,
    [nx, ny, nz] = frame.normal;
  const d = new Float64Array(vertexCount);
  let snapped = 0,
    dmin = Infinity,
    dmax = -Infinity;
  const measured = new Uint8Array(vertexCount);
  for (const v of C) {
    if (measured[v]) continue;
    measured[v] = 1;
    const x =
      (P[3 * v] - ox) * nx +
      (P[3 * v + 1] - oy) * ny +
      (P[3 * v + 2] - oz) * nz;
    dmin = Math.min(dmin, x);
    dmax = Math.max(dmax, x);
    if (x !== 0 && Math.abs(x) <= tolerance) snapped++;
    d[v] = Math.abs(x) <= tolerance ? 0 : x;
  }

  // Classify each shell triangle.
  const side = new Uint8Array(tris.length);
  const collapsed = new Uint8Array(tris.length);
  let collapsedCount = 0,
    zeroArea = 0;
  for (let k = 0; k < tris.length; k++) {
    const a = C[3 * k],
      b = C[3 * k + 1],
      c = C[3 * k + 2];
    if (a === b || b === c || c === a) {
      collapsed[k] = 1;
      collapsedCount++;
      zeroArea++;
    } else if (area2(P, a, b, c) === 0) zeroArea++;
    const hi = Math.max(d[a], d[b], d[c]),
      lo = Math.min(d[a], d[b], d[c]);
    side[k] =
      hi > 0
        ? lo < 0
          ? Side.Cross
          : Side.Above
        : lo < 0
          ? Side.Below
          : Side.On;
  }
  if (!side.some((s) => s === Side.Above || s === Side.Cross))
    throw new TrimError(
      TrimFailure.PlaneMisses,
      `No part of shell ${cut.shell} lies on the removal side; its distances run ${dmin.toFixed(3)} to ${dmax.toFixed(3)}`,
    );

  // Pieces on the removal side, in first-triangle order.
  const root = connectedVertices(vertexCount, C, (v) => d[v] > 0);
  const pieceOf = new Int32Array(tris.length).fill(-1);
  const pieceIds = new Map<number, number>();
  for (let k = 0; k < tris.length; k++) {
    if (side[k] !== Side.Above && side[k] !== Side.Cross) continue;
    let v = C[3 * k];
    for (let c = 1; c < 3 && !(d[v] > 0); c++) v = C[3 * k + c];
    const r = root(v);
    if (!pieceIds.has(r)) pieceIds.set(r, pieceIds.size);
    pieceOf[k] = pieceIds.get(r)!;
  }

  // Edges of the shell's proper triangles.
  const edgeKey = (a: number, b: number) =>
    a < b ? a * vertexCount + b : b * vertexCount + a;
  const edges = new Map<number, number[]>();
  for (let k = 0; k < tris.length; k++) {
    if (collapsed[k]) continue;
    for (let c = 0; c < 3; c++) {
      const key = edgeKey(C[3 * k + c], C[3 * k + ((c + 1) % 3)]);
      const list = edges.get(key);
      if (list) list.push(k);
      else edges.set(key, [k]);
    }
  }
  joinCoplanarPatches(tris.length, C, side, collapsed, pieceOf, edges, edgeKey);

  const { verdict, report } = selectPieces({
    P,
    C,
    d,
    side,
    pieceOf,
    pieces: pieceIds.size,
    box: cut.box,
    frame,
  });

  // Act on whole source triangles.
  const action = new Uint8Array(total);
  const local = new Int32Array(total).fill(-1);
  let coplanarRemoved = 0;
  for (let k = 0; k < tris.length; k++) {
    local[tris[k]] = k;
    if (pieceOf[k] < 0 || verdict[pieceOf[k]] !== 1) continue;
    const clip = side[k] === Side.Cross && !collapsed[k];
    action[tris[k]] = clip ? Action.Clip : Action.Remove;
    if (side[k] === Side.On) coplanarRemoved++;
  }

  const out: number[] = [],
    origin: number[] = [],
    extra: number[] = [];
  const cuts = new Map<number, number>();
  const cutVertex = (a: number, b: number) => {
    const key = edgeKey(a, b);
    let id = cuts.get(key);
    if (id === undefined) {
      id = vertexCount + cuts.size;
      cuts.set(key, id);
      extra.push(...cutPoint(P, d, a, b));
    }
    return id;
  };
  // Cap boundary edges: kept edges reversed, in triangle order.
  const boundary: [number, number][] = [];
  for (let t = 0; t < total; t++) {
    const act = action[t];
    if (act === Action.Remove) continue;
    const k = local[t];
    if (act === Action.Keep) {
      out.push(I[3 * t], I[3 * t + 1], I[3 * t + 2]);
      origin.push(t);
      if (k < 0 || collapsed[k]) continue;
      for (let c = 0; c < 3; c++) {
        const a = C[3 * k + c],
          b = C[3 * k + ((c + 1) % 3)];
        if (d[a] !== 0 || d[b] !== 0) continue;
        const nearby = edges.get(edgeKey(a, b))!;
        if (nearby.some((m) => action[tris[m]] === Action.Remove))
          boundary.push([b, a]);
      }
      continue;
    }
    // Clip: walk from a kept corner, keeping corners on the near side and
    // a cut vertex on each crossing edge. The chord joins the last point
    // before the far corners to the first point after them.
    const corner = [0, 1, 2].map((c) => C[3 * k + c]);
    const start = [0, 1, 2].find((c) => d[corner[c]] < 0)!;
    const poly: number[] = [],
      node: number[] = [];
    let skipped = false,
      chord: [number, number] | undefined;
    const keep = (index: number, id: number) => {
      if (skipped) chord = [node[node.length - 1], id];
      skipped = false;
      poly.push(index);
      node.push(id);
    };
    for (let j = 0; j < 3; j++) {
      const c0 = (start + j) % 3,
        c1 = (start + j + 1) % 3;
      const a = corner[c0],
        b = corner[c1];
      if (d[a] <= 0) keep(I[3 * t + c0], a);
      else skipped = true;
      if (d[a] * d[b] < 0) {
        const id = cutVertex(a, b);
        keep(id, id);
      }
    }
    for (let j = 2; j < poly.length; j++) {
      out.push(poly[0], poly[j - 1], poly[j]);
      origin.push(t);
    }
    boundary.push([chord![1], chord![0]]);
  }

  const live = liveEdges(boundary);

  const xyz = (n: number): TrimVec =>
    n < vertexCount
      ? [P[3 * n], P[3 * n + 1], P[3 * n + 2]]
      : [
          extra[3 * (n - vertexCount)],
          extra[3 * (n - vertexCount) + 1],
          extra[3 * (n - vertexCount) + 2],
        ];
  const [ux, uy, uz] = frame.u,
    [vx, vy, vz] = frame.v;
  const uv = (n: number): Uv => {
    const [x, y, z] = xyz(n);
    return [
      (x - ox) * ux + (y - oy) * uy + (z - oz) * uz,
      (x - ox) * vx + (y - oy) * vy + (z - oz) * vz,
    ];
  };
  const loops = traceLoops(live.edges, uv, xyz);
  let maxCapDeviation = 0;
  for (const loop of loops)
    for (const n of loop) {
      const p = xyz(n);
      maxCapDeviation = Math.max(
        maxCapDeviation,
        Math.abs((p[0] - ox) * nx + (p[1] - oy) * ny + (p[2] - oz) * nz),
      );
    }
  const cap = capLoops(loops, uv, xyz);
  out.push(...cap.triangles);
  for (let i = 0; i < cap.triangles.length / 3; i++) origin.push(-1);
  const split = out.length / 3;

  // Split: the selected part follows as its own closed solid. Its corners
  // on the plane get twin vertices, so it shares no index with the body.
  if (cut.mode === TrimMode.Split) {
    const twins = new Map<number, number>();
    const twin = (n: number) => {
      let id = twins.get(n);
      if (id === undefined) {
        id = vertexCount + extra.length / 3;
        twins.set(n, id);
        extra.push(...xyz(n));
      }
      return id;
    };
    const far = (raw: number) => (d[canon[raw]] === 0 ? twin(canon[raw]) : raw);
    for (let t = 0; t < total; t++) {
      if (action[t] === Action.Remove) {
        out.push(far(I[3 * t]), far(I[3 * t + 1]), far(I[3 * t + 2]));
        origin.push(t);
      } else if (action[t] === Action.Clip) {
        const k = local[t];
        const poly: number[] = [];
        const start = [0, 1, 2].find((c) => d[C[3 * k + c]] > 0)!;
        for (let j = 0; j < 3; j++) {
          const c0 = (start + j) % 3,
            c1 = (start + j + 1) % 3;
          const a = C[3 * k + c0],
            b = C[3 * k + c1];
          if (d[a] >= 0) poly.push(far(I[3 * t + c0]));
          if (d[a] * d[b] < 0) poly.push(twin(cuts.get(edgeKey(a, b))!));
        }
        for (let j = 2; j < poly.length; j++) {
          out.push(poly[0], poly[j - 1], poly[j]);
          origin.push(t);
        }
      }
    }
    for (let i = 0; i < cap.triangles.length; i += 3) {
      const [a, b, c] = cap.triangles.slice(i, i + 3);
      out.push(twin(a), twin(c), twin(b));
      origin.push(-1);
    }
  }

  const positions = new Float32Array(P.length + extra.length);
  positions.set(P);
  positions.set(extra, P.length);
  const indices = Uint32Array.from(out);
  const capCorners = Float32Array.from(cap.triangles.flatMap(xyz));
  const bytes = (a: Float32Array | Uint32Array) =>
    new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const removed: number[] = [],
    clipped: number[] = [];
  for (let t = 0; t < total; t++)
    if (action[t] === Action.Remove) removed.push(t);
    else if (action[t] === Action.Clip) clipped.push(t);
  const clippedOut = origin
    .slice(0, split)
    .filter((t) => t >= 0 && action[t] === Action.Clip).length;
  return {
    positions,
    indices,
    origin: Int32Array.from(origin),
    split,
    removed,
    clipped,
    added: clippedOut + cap.triangles.length / 3,
    capTriangles: cap.triangles.length / 3,
    caps: cap.caps,
    axes: { normal: frame.normal, u: frame.u, v: frame.v },
    pieces: report,
    tolerance,
    maxCapDeviation,
    notes: {
      welded,
      collapsed: collapsedCount,
      zeroArea,
      snapped,
      coplanarRemoved,
      duplicateEdges: live.duplicate,
      cancelledEdges: live.cancelled,
      thinCapTriangles: cap.thin,
      flatLoops: cap.flat,
    },
    digest: createHash('sha256')
      .update(bytes(positions))
      .update(bytes(indices))
      .digest('hex'),
    capDigest: createHash('sha256').update(bytes(capCorners)).digest('hex'),
  };
}
