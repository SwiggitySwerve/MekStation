/**
 * Internal planar clip-and-cap pass for `bodySegmentation.ts`.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { FrameVec3 } from './frames';
import type { ISectionCut, ISectionCutBounds } from './hardpoints';

import {
  capLoops2D,
  liveEdges,
  planeFrame,
  traceLoops,
  type IPlaneFrame,
  type Uv2,
} from './planarClip';

export const pointKey = (x: number, y: number, z: number): string =>
  `${Math.fround(x) || 0},${Math.fround(y) || 0},${Math.fround(z) || 0}`;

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

function unitNormal(
  nx: number,
  ny: number,
  nz: number,
  fb: FrameVec3,
): FrameVec3 {
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-6 && Number.isFinite(len)) return [nx / len, ny / len, nz / len];
  const fl = Math.hypot(fb[0], fb[1], fb[2]);
  return fl > 1e-6 ? [fb[0] / fl, fb[1] / fl, fb[2] / fl] : [0, 0, 1];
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

function appendCapTriangles(
  out: IMiniatureSurface[],
  group: MechPartGroup,
  frame: IPlaneFrame,
  planePts: readonly FrameVec3[],
  tris: readonly (readonly [number, number, number])[],
): void {
  const nodeMap = new Map<number, number>();
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  const capVert = (n: number) => {
    let v = nodeMap.get(n);
    if (v === undefined) {
      v = pos.length / 3;
      nodeMap.set(n, v);
      pos.push(...planePts[n]);
      norm.push(...frame.normal);
    }
    return v;
  };
  for (const [a, b, c] of tris) idx.push(capVert(a), capVert(b), capVert(c));

  const existing = out.findIndex(
    (s) => s.group === group && s.material === MechPartMaterial.Frame,
  );
  if (existing < 0) {
    out.push({
      group,
      material: MechPartMaterial.Frame,
      positions: new Float32Array(pos),
      normals: new Float32Array(norm),
      indices: new Uint32Array(idx),
    });
    return;
  }
  const prev = out[existing];
  const vOff = prev.positions.length / 3;
  const mergedPos = new Float32Array(prev.positions.length + pos.length);
  const mergedNorm = new Float32Array(prev.normals.length + norm.length);
  const mergedIdx = new Uint32Array(prev.indices.length + idx.length);
  mergedPos.set(prev.positions);
  mergedPos.set(pos, prev.positions.length);
  mergedNorm.set(prev.normals);
  mergedNorm.set(norm, prev.normals.length);
  mergedIdx.set(prev.indices);
  for (let k = 0; k < idx.length; k++) {
    mergedIdx[prev.indices.length + k] = idx[k] + vOff;
  }
  out[existing] = {
    group: prev.group,
    material: prev.material,
    positions: mergedPos,
    normals: mergedNorm,
    indices: mergedIdx,
  };
}

export function applyClipAndCapCut(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
): {
  readonly surfaces: IMiniatureSurface[];
  readonly removedTriangles: number;
  readonly capTriangles: number;
} {
  const frame = planeFrame(cut.plane.point, cut.plane.normal);
  let largest = 1;
  for (const s of surfaces) {
    if (s.group !== cut.group) continue;
    for (let i = 0; i < s.positions.length; i++) {
      largest = Math.max(largest, Math.abs(s.positions[i]));
    }
  }
  const tol = 1e-5 * largest;

  const planePtId = new Map<string, number>();
  const planePts: FrameVec3[] = [];
  const regPt = (p: FrameVec3) => {
    const k = pointKey(p[0], p[1], p[2]);
    let id = planePtId.get(k);
    if (id === undefined) {
      id = planePts.length;
      planePtId.set(k, id);
      planePts.push(p);
    }
    return id;
  };

  const boundary: (readonly [number, number])[] = [];
  const removedOnPlane = new Set<string>();
  const keptOnPlane: (readonly [number, number])[] = [];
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
      dist[v] = Math.abs(d) <= tol ? 0 : d;
    }

    const pos: number[] = [];
    const norm: number[] = [];
    const idx: number[] = [];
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
        nv = pos.length / 3;
        remap[v] = nv;
        pos.push(...readP(v));
        norm.push(...readN(v));
      }
      return nv;
    };

    for (let i = 0; i < s.indices.length; i += 3) {
      const verts = [s.indices[i], s.indices[i + 1], s.indices[i + 2]];
      if (
        cut.bounds &&
        !verts.some((v) =>
          inBounds(
            s.positions[3 * v],
            s.positions[3 * v + 1],
            s.positions[3 * v + 2],
            cut.bounds!,
            tol,
          ),
        )
      ) {
        idx.push(copyOrig(verts[0]), copyOrig(verts[1]), copyOrig(verts[2]));
        continue;
      }

      const ds = [dist[verts[0]], dist[verts[1]], dist[verts[2]]];
      const hi = Math.max(ds[0], ds[1], ds[2]);
      const lo = Math.min(ds[0], ds[1], ds[2]);

      if (hi <= 0) {
        idx.push(copyOrig(verts[0]), copyOrig(verts[1]), copyOrig(verts[2]));
        if (lo < 0) {
          for (let e = 0; e < 3; e++) {
            if (ds[e] === 0 && ds[(e + 1) % 3] === 0) {
              const pa = regPt(readP(verts[e]));
              const pb = regPt(readP(verts[(e + 1) % 3]));
              if (pa !== pb) keptOnPlane.push([pa, pb]);
            }
          }
        }
        continue;
      }
      if (lo >= 0) {
        removedTriangles++;
        for (let e = 0; e < 3; e++) {
          if (ds[e] === 0 && ds[(e + 1) % 3] === 0) {
            const pa = regPt(readP(verts[e]));
            const pb = regPt(readP(verts[(e + 1) % 3]));
            if (pa !== pb) removedOnPlane.add(`${pa}>${pb}`);
          }
        }
        continue;
      }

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
          const pCut = canonicalCutPoint(readP(a), da, readP(b), db);
          const t = da / (da - db);
          const nCut = unitNormal(
            na[0] + t * (nb[0] - na[0]),
            na[1] + t * (nb[1] - na[1]),
            na[2] + t * (nb[2] - na[2]),
            na,
          );
          const nv = pos.length / 3;
          pos.push(...pCut);
          norm.push(...nCut);
          const nodeId = regPt(pCut);
          if (da < 0 && db > 0) exitNode = nodeId;
          else {
            enterNode = nodeId;
            skipped = false;
          }
          polyIdx.push(nv);
        }
      }
      for (let j = 2; j < polyIdx.length; j++) {
        idx.push(polyIdx[0], polyIdx[j - 1], polyIdx[j]);
      }
      if (enterNode >= 0 && exitNode >= 0 && enterNode !== exitNode) {
        boundary.push([enterNode, exitNode]);
      }
    }

    if (idx.length > 0) {
      out.push({
        group: s.group,
        material: s.material,
        positions: new Float32Array(pos),
        normals: new Float32Array(norm),
        indices: new Uint32Array(idx),
      });
    }
  }

  for (const [pa, pb] of keptOnPlane) {
    if (removedOnPlane.has(`${pb}>${pa}`)) boundary.push([pb, pa]);
  }

  let capTriangles = 0;
  if (boundary.length >= 3) {
    const live = liveEdges(boundary);
    if (live.edges.length >= 3) {
      const [ox, oy, oz] = frame.origin;
      const [ux, uy, uz] = frame.u;
      const [vx, vy, vz] = frame.v;
      const uv = (node: number): Uv2 => {
        const p = planePts[node];
        return [
          (p[0] - ox) * ux + (p[1] - oy) * uy + (p[2] - oz) * uz,
          (p[0] - ox) * vx + (p[1] - oy) * vy + (p[2] - oz) * vz,
        ];
      };
      const tris = capLoops2D(
        traceLoops(live.edges, uv, { strict: false }),
        uv,
      );
      if (tris.length > 0) {
        capTriangles = tris.length;
        appendCapTriangles(out, cut.group, frame, planePts, tris);
      }
    }
  }
  return { surfaces: out, removedTriangles, capTriangles };
}
