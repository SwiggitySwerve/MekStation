/**
 * Internal planar clip-and-cap pass for `bodySegmentation.ts`.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { FrameVec3 } from './frames';
import type { ISectionCut, ISectionCutBounds } from './hardpoints';

import {
  clipBoundedVolume,
  clipRepairedPlane,
  type IClipResult,
  type IPlaneClip,
  type IPlaneSplit,
} from './boundedClip';
import { boundedContours, type IContourSpan } from './boundedContours';
import { SAME_LINE, uncappedLength } from './capCoverage';
import { appendCapTriangles } from './capSurface';
import { forgetPoints, pointKey, unitNormal } from './clipEdgeSplits';
import { determinant } from './frames';
import {
  capLoops2D,
  liveEdges,
  planeFrame,
  planeUv,
  traceLoops,
  type IPlaneFrame,
} from './planarClip';
import { edgeKey, PointWeld } from './pointWeld';

export { pointKey };

// Looked up once: Jest's test environments make each global read dear.
const abs = Math.abs,
  max = Math.max,
  min = Math.min;

// Output buffers, reused by every surface of one body and copied out at
// their used length. `clipPlane` is never re-entered while they are in use.
let posOut = new Float32Array(0);
let normOut = new Float32Array(0);
let idxOut = new Uint32Array(0);

/** Let go of what cuts keep for each other. A game cuts a body now and then,
 * so nothing of it should stay in memory between two bodies. */
export function releaseCutMemory(): void {
  posOut = new Float32Array(0);
  normOut = new Float32Array(0);
  idxOut = new Uint32Array(0);
  forgetPoints();
}

export const inBounds = (
  x: number,
  y: number,
  z: number,
  b: ISectionCutBounds,
  eps = 0,
): boolean =>
  x >= b.lo[0] - eps &&
  x <= b.hi[0] + eps &&
  y >= b.lo[1] - eps &&
  y <= b.hi[1] + eps &&
  z >= b.lo[2] - eps &&
  z <= b.hi[2] + eps;

export const signedDist = (
  x: number,
  y: number,
  z: number,
  f: IPlaneFrame,
): number =>
  (x - f.origin[0]) * f.normal[0] +
  (y - f.origin[1]) * f.normal[1] +
  (z - f.origin[2]) * f.normal[2];

/** How far from the plane a point can lie and still count as in it. */
export function planeTolerance(pieces: readonly IMiniatureSurface[]): number {
  let largest = 1;
  for (const { positions } of pieces)
    for (let i = 0; i < positions.length; i++)
      largest = max(largest, abs(positions[i]));
  return 1e-5 * largest;
}

function canonicalCutPoint(
  a: FrameVec3,
  da: number,
  b: FrameVec3,
  db: number,
): FrameVec3 {
  const ord =
    a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];
  const [p0, p1, d0, d1] = ord ? [a, b, da, db] : [b, a, db, da];
  const t = d0 / (d0 - d1);
  return [
    Math.fround(p0[0] + t * (p1[0] - p0[0])),
    Math.fround(p0[1] + t * (p1[1] - p0[1])),
    Math.fround(p0[2] + t * (p1[2] - p0[2])),
  ];
}

/** Keep an existing wall only on the side containing its solid. Without
 * this test, removing the adjacent limb can leave a pair of coincident
 * faces hanging in the space previously occupied by both limbs. */
function ownsWall(
  a: FrameVec3,
  b: FrameVec3,
  c: FrameVec3,
  normal: FrameVec3,
): boolean {
  const edge = (p: FrameVec3): FrameVec3 => [
    p[0] - a[0],
    p[1] - a[1],
    p[2] - a[2],
  ];
  return determinant([edge(b), edge(c), normal]) > 0;
}

/** Whether every vertex is drawn, in the order of its number, as in the
 * surfaces that `clipPlane` writes. */
function isTidy({ positions, indices }: IMiniatureSurface): boolean {
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] > next) return false;
    if (indices[i] === next) next++;
  }
  return 3 * next === positions.length;
}

export function applyClipAndCapCut(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  repair = false,
): IClipResult {
  if (cut.clipBounds && cut.bounds) {
    return clipBoundedVolume(surfaces, cut, cut.bounds, clipPlane);
  }
  // A plain plane that caps its whole outline stays as it always was. Where the print
  // itself has a hole, the repair can close one part and open a longer one.
  const plain = clipPlane(surfaces, cut, undefined, repair);
  if (!repair || !plain.open) return plain;
  const repaired = clipRepairedPlane(surfaces, cut, clipPlane);
  return repaired.open < plain.open - SAME_LINE
    ? { ...repaired, plain: plain.surfaces }
    : plain;
}

function clipPlane(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  split?: IPlaneSplit,
  measured = split?.keepsFlat,
): IPlaneClip {
  const frame = planeFrame(cut.plane.point, cut.plane.normal);
  const tol = planeTolerance(surfaces.filter((s) => s.group === cut.group));

  const planePtId = new PointWeld(256);
  const planePts: FrameVec3[] = [];
  const spans: (IContourSpan | undefined)[] = [];
  const regPt = (p: FrameVec3) => {
    const id = planePtId.add(p[0], p[1], p[2]);
    if (id === planePts.length) planePts.push(p);
    return id;
  };

  const boundary: (readonly [number, number])[] = [];
  const removedOnPlane = new Set<number>();
  const removedEdges: (readonly [number, number])[] = [];
  const keptOnPlane: (readonly [number, number])[] = [];
  // Other edges that stay in the plane: of faces that lie in it, and of faces
  // that the box spares.
  const alsoOnPlane: (readonly [number, number])[] = [];
  let removedTriangles = 0;
  const out: IMiniatureSurface[] = [];

  for (const s of surfaces) {
    if (s.group !== cut.group) {
      out.push(s);
      continue;
    }
    if (s.indices.length === 0) continue;

    const vCount = s.positions.length / 3;
    const dist = new Float64Array(vCount);
    for (let v = 0; v < vCount; v++) {
      const d = signedDist(
        s.positions[3 * v],
        s.positions[3 * v + 1],
        s.positions[3 * v + 2],
        frame,
      );
      dist[v] = abs(d) <= tol ? 0 : d;
    }
    if (split?.skipCaps && s.indices.every((v) => dist[v] < 0)) {
      out.push(s);
      continue;
    }

    if (isTidy(s) && dist.every((d) => d < 0)) {
      // Nothing is cut or even touched, and a copy would hold the same bits.
      out.push(s);
      continue;
    }

    const positions = s.positions,
      normals = s.normals,
      indices = s.indices;
    const triangles = indices.length;
    // A cut triangle adds two points at most and draws two triangles.
    const room = 3 * (vCount + (2 * triangles) / 3 + 3);
    if (posOut.length < room) {
      posOut = new Float32Array(2 * room);
      normOut = new Float32Array(2 * room);
    }
    if (idxOut.length < 2 * triangles + 6)
      idxOut = new Uint32Array(4 * triangles + 6);
    const pos = posOut,
      norm = normOut,
      idx = idxOut;
    let points = 0,
      drawn = 0;
    const remap = new Int32Array(vCount).fill(-1);
    const readP = (v: number): FrameVec3 => [
      s.positions[3 * v],
      s.positions[3 * v + 1],
      s.positions[3 * v + 2],
    ];
    const readN = (v: number): FrameVec3 => [
      s.normals[3 * v],
      s.normals[3 * v + 1],
      s.normals[3 * v + 2],
    ];
    const copyOrig = (v: number) => {
      let nv = remap[v];
      if (nv < 0) {
        nv = points++;
        remap[v] = nv;
        const from = 3 * v,
          to = 3 * nv;
        pos[to] = positions[from];
        pos[to + 1] = positions[from + 1];
        pos[to + 2] = positions[from + 2];
        norm[to] = normals[from];
        norm[to + 1] = normals[from + 1];
        norm[to + 2] = normals[from + 2];
      }
      return nv;
    };

    const edgesInPlane = (a: number, b: number, c: number) => {
      const verts = [a, b, c];
      const edges: (readonly [number, number])[] = [];
      for (let e = 0; e < 3; e++) {
        const from = verts[e],
          to = verts[(e + 1) % 3];
        if (dist[from] !== 0 || dist[to] !== 0) continue;
        const pa = regPt(readP(from));
        const pb = regPt(readP(to));
        if (pa !== pb) edges.push([pa, pb]);
      }
      return edges;
    };

    const bounds = cut.bounds;
    const within = (v: number) =>
      inBounds(
        positions[3 * v],
        positions[3 * v + 1],
        positions[3 * v + 2],
        bounds!,
        tol,
      );
    const keep = (a: number, b: number, c: number) => {
      idx[drawn] = copyOrig(a);
      idx[drawn + 1] = copyOrig(b);
      idx[drawn + 2] = copyOrig(c);
      drawn += 3;
    };

    for (let i = 0; i < triangles; i += 3) {
      const i0 = indices[i],
        i1 = indices[i + 1],
        i2 = indices[i + 2];
      if (bounds && !within(i0) && !within(i1) && !within(i2)) {
        keep(i0, i1, i2);
        if (measured) alsoOnPlane.push(...edgesInPlane(i0, i1, i2));
        continue;
      }

      const d0 = dist[i0],
        d1 = dist[i1],
        d2 = dist[i2];
      const hi = max(d0, d1, d2);
      const lo = min(d0, d1, d2);

      // Both sides need the rim of an earlier coplanar wall so that a
      // subsequent section cut can continue the contour along it.
      if (
        hi <= 0 &&
        (!split ||
          split.keepsFlat ||
          lo < 0 ||
          ownsWall(readP(i0), readP(i1), readP(i2), frame.normal))
      ) {
        keep(i0, i1, i2);
        if (d0 !== 0 && d1 !== 0 && d2 !== 0) continue;
        if (lo === 0 && measured) alsoOnPlane.push(...edgesInPlane(i0, i1, i2));
        else if (lo < 0 || split?.caps)
          keptOnPlane.push(...edgesInPlane(i0, i1, i2));
        continue;
      }
      if (lo >= 0) {
        removedTriangles++;
        if (d0 !== 0 && d1 !== 0 && d2 !== 0) continue;
        for (const edge of edgesInPlane(i0, i1, i2)) {
          removedOnPlane.add(edgeKey(edge[0], edge[1]));
          removedEdges.push(edge);
        }
        continue;
      }
      const verts = [i0, i1, i2],
        ds = [d0, d1, d2];

      const start = ds[0] < 0 ? 0 : ds[1] < 0 ? 1 : 2;
      const polyIdx: number[] = [];
      let exitNode = -1;
      let enterNode = -1;
      let skipped = false;

      for (let j = 0; j < 3; j++) {
        const c0 = (start + j) % 3;
        const c1 = (start + j + 1) % 3;
        const [a, b, da, db] = [verts[c0], verts[c1], ds[c0], ds[c1]];
        if (da <= 0) {
          const nv = copyOrig(a);
          if (skipped) {
            enterNode = regPt(readP(a));
            skipped = false;
          }
          polyIdx.push(nv);
          if (da === 0 && db > 0) exitNode = regPt(readP(a));
        } else {
          skipped = true;
        }
        if (da * db < 0) {
          const na = readN(a);
          const nb = readN(b);
          const pa = readP(a),
            pb = readP(b);
          const pCut = canonicalCutPoint(pa, da, pb, db);
          split?.onSplit?.(pa, pb, pCut);
          const t = da / (da - db);
          const nCut = unitNormal(
            na[0] + t * (nb[0] - na[0]),
            na[1] + t * (nb[1] - na[1]),
            na[2] + t * (nb[2] - na[2]),
            na,
          );
          const nv = points++;
          pos[3 * nv] = pCut[0];
          pos[3 * nv + 1] = pCut[1];
          pos[3 * nv + 2] = pCut[2];
          norm[3 * nv] = nCut[0];
          norm[3 * nv + 1] = nCut[1];
          norm[3 * nv + 2] = nCut[2];
          const nodeId = regPt(pCut);
          if (split?.caps && !split.caps.has(s))
            spans[nodeId] =
              da < db ? { pa, pb, da, db } : { pa: pb, pb: pa, da: db, db: da };
          if (da < 0 && db > 0) exitNode = nodeId;
          else {
            enterNode = nodeId;
            skipped = false;
          }
          polyIdx.push(nv);
        }
      }
      for (let j = 2; j < polyIdx.length; j++) {
        idx[drawn] = polyIdx[0];
        idx[drawn + 1] = polyIdx[j - 1];
        idx[drawn + 2] = polyIdx[j];
        drawn += 3;
      }
      if (enterNode >= 0 && exitNode >= 0 && enterNode !== exitNode) {
        boundary.push([enterNode, exitNode]);
      }
    }

    if (drawn > 0) {
      out.push({
        group: s.group,
        material: s.material,
        positions: pos.slice(0, 3 * points),
        normals: norm.slice(0, 3 * points),
        indices: idx.slice(0, drawn),
      });
      if (split?.caps?.has(s)) split.caps.add(out[out.length - 1]);
    }
  }

  // Everything kept that ends in the plane, whether or not this cut opened it.
  const kept = [...keptOnPlane, ...alsoOnPlane];
  const facing = (edges: typeof kept) =>
    edges.map(([pa, pb]) => [pb, pa] as const);
  const rim = [...boundary, ...facing(kept)];
  // A face in the plane needs a cap beside it only where the other kept faces
  // do not already close it.
  const standing = split?.keepsFlat
    ? liveEdges(kept, { preserveMultiplicity: true }).edges
    : keptOnPlane;
  for (const [pa, pb] of standing) {
    if (removedOnPlane.has(edgeKey(pb, pa))) boundary.push([pb, pa]);
  }

  let capTriangles = 0;
  let open = 0;
  if ((boundary.length >= 3 || measured) && !split?.skipCaps) {
    // Distinct closed artist shells can share a directed edge along part
    // of the cut. Both loops need it. Opposite edges still cancel in pairs.
    const contours = { preserveMultiplicity: Boolean(split?.caps) };
    const live = liveEdges(boundary, contours);
    // Copies of an edge can cancel out of the plain walk and still be open.
    if (live.edges.length >= 3 || measured) {
      const uv = (node: number) => planeUv(frame, planePts[node]);
      const tris = capLoops2D(
        split?.snaps
          ? boundedContours(
              live.edges,
              planePts,
              uv,
              split.snaps,
              spans,
              split.onContourSplit,
            )
          : traceLoops(live.edges, uv, { strict: false }),
        uv,
        contours,
      );
      if (measured) {
        const before = facing([...kept, ...removedEdges]);
        open = uncappedLength(rim, tris, uv, before);
      }
      if (tris.length > 0) {
        capTriangles = tris.length;
        appendCapTriangles(
          out,
          cut.group,
          frame,
          planePts,
          tris,
          Boolean(split?.caps),
        );
        split?.caps?.add(out[out.length - 1]);
      }
    }
  }
  return { surfaces: out, removedTriangles, capTriangles, open };
}
