/**
 * The JR7-F print has no launcher. The same artist's JR7-D print carries
 * its centre-torso SRM-4 as a four-tube rack on top of the back. Register
 * the shared torso sculpt of both prints and measure that rack's mouth
 * plate on the JR7-D mesh, in the JR7-F print's frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';
import type {
  FrameVec3,
  IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import { cross, dot } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { sub } from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IGalleryPrint } from './selection';

import { readGalleryLevel } from './inputs';
import { rayHits } from './rayHits';
import { stripMesh, type IStripMesh } from './stripMesh';

const BODY = 'jenner-jr7-f';
const DONOR = 'jenner-jr7-d';
// Two prints of the same torso sculpt register to within this median
// distance (model units). Anything looser is a different sculpt.
const MAX_RESIDUAL = 0.05;
const MAX_ROTATION = 15;

type V = FrameVec3;

export interface IBackRack {
  /** Centre of the rack's mouth plate, in the JR7-F print's frame. */
  readonly center: FrameVec3;
  /** Bore axis, normal to the mouth plate. */
  readonly forward: FrameVec3;
  readonly width: number;
  readonly height: number;
  /** Measured tube mouths across the plate, in JR7-F model units. */
  readonly wells: readonly {
    readonly x: number;
    readonly z: number;
    readonly radius: number;
  }[];
  readonly registration: {
    readonly scale: number;
    readonly rotation: number;
    readonly medianResidual: number;
  };
}

const unit = (a: V): V => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

function vertex(mesh: IStripMesh, i: number): V {
  const p = mesh.positions;
  return [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
}

function shellVertices(mesh: IStripMesh, triangles: readonly number[]): V[] {
  const ids = new Set<number>();
  for (const t of triangles)
    for (let k = 0; k < 3; k++) ids.add(mesh.indices[3 * t + k]);
  return [...ids].sort((a, b) => a - b).map((i) => vertex(mesh, i));
}

/** The torso is the largest upper shell that spans the centreline. */
function torsoShell(mesh: IStripMesh) {
  return [...mesh.shells]
    .filter((s) => s.lo[0] < 0 && s.hi[0] > 0)
    .sort((a, b) => b.triangles.length - a.triangles.length)[0];
}

function rotate(q: readonly number[], v: V): V {
  const [w, x, y, z] = q;
  return [
    (1 - 2 * (y * y + z * z)) * v[0] +
      2 * (x * y - w * z) * v[1] +
      2 * (x * z + w * y) * v[2],
    2 * (x * y + w * z) * v[0] +
      (1 - 2 * (x * x + z * z)) * v[1] +
      2 * (y * z - w * x) * v[2],
    2 * (x * z - w * y) * v[0] +
      2 * (y * z + w * x) * v[1] +
      (1 - 2 * (x * x + y * y)) * v[2],
  ];
}

interface ISimilarity {
  readonly q: readonly number[];
  readonly s: number;
  readonly t: V;
}

const mapPoint = ({ q, s, t }: ISimilarity, p: V): V => {
  const r = rotate(q, p);
  return [s * r[0] + t[0], s * r[1] + t[1], s * r[2] + t[2]];
};

/** Horn's closed-form similarity between paired points. The largest
 * eigenvector comes from a shifted power iteration, so it is deterministic. */
function horn(a: readonly V[], b: readonly V[]): ISimilarity {
  const n = a.length;
  const mean = (pts: readonly V[]): V => [
    pts.reduce((s, p) => s + p[0], 0) / n,
    pts.reduce((s, p) => s + p[1], 0) / n,
    pts.reduce((s, p) => s + p[2], 0) / n,
  ];
  const ca = mean(a),
    cb = mean(b);
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let spread = 0;
  for (let i = 0; i < n; i++) {
    const p = sub(a[i], ca),
      q = sub(b[i], cb);
    spread += dot(p, p);
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) S[3 * r + c] += p[r] * q[c];
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const shift = N.flat().reduce((s, v) => s + Math.abs(v), 0);
  let q = [1, 0, 0, 0];
  for (let k = 0; k < 500; k++) {
    const r = N.map((row, i) =>
      row.reduce((s, v, j) => s + v * q[j], shift * q[i]),
    );
    const l = Math.hypot(...r);
    q = r.map((v) => v / l);
  }
  let along = 0;
  for (let i = 0; i < n; i++)
    along += dot(rotate(q, sub(a[i], ca)), sub(b[i], cb));
  const s = along / spread;
  const rc = rotate(q, ca);
  return { q, s, t: [cb[0] - s * rc[0], cb[1] - s * rc[1], cb[2] - s * rc[2]] };
}

function nearest(points: readonly V[], cell: number) {
  const grid = new Map<string, V[]>();
  const key = (p: V) => p.map((n) => Math.floor(n / cell)).join(',');
  for (const p of points) {
    const k = key(p);
    const bucket = grid.get(k);
    if (bucket) bucket.push(p);
    else grid.set(k, [p]);
  }
  return (q: V): { p: V; d: number } | undefined => {
    const c = q.map((n) => Math.floor(n / cell));
    let best: { p: V; d: number } | undefined;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const p of grid.get(
            [c[0] + dx, c[1] + dy, c[2] + dz].join(','),
          ) ?? []) {
            const d = Math.hypot(...sub(p, q));
            if (!best || d < best.d) best = { p, d };
          }
    return best;
  };
}

/** Trimmed similarity ICP of the donor torso onto the body torso. */
function registerTorso(from: readonly V[], to: readonly V[], start: V) {
  const near = nearest(to, 0.6);
  let x: ISimilarity = { q: [1, 0, 0, 0], s: 1, t: start };
  for (let it = 0; it < 60; it++) {
    const pairs: [V, V, number][] = [];
    for (const p of from) {
      const hit = near(mapPoint(x, p));
      if (hit) pairs.push([p, hit.p, hit.d]);
    }
    pairs.sort((a, b) => a[2] - b[2]);
    const keep = pairs.slice(0, Math.floor(pairs.length * 0.8));
    if (keep.length < 100) return;
    x = horn(
      keep.map((k) => k[0]),
      keep.map((k) => k[1]),
    );
  }
  const residuals = from
    .map((p) => near(mapPoint(x, p))?.d ?? Infinity)
    .sort((a, b) => a - b);
  const rotation =
    (2 * Math.acos(Math.min(1, Math.abs(x.q[0]))) * 180) / Math.PI;
  return { x, rotation, median: residuals[Math.floor(residuals.length / 2)] };
}

/** The mouth plate faces forward and up. Its wells are the recessed rings
 * between the chamfer and the bore, clustered across the plate. */
function mouthPlate(mesh: IStripMesh, triangles: readonly number[]) {
  const groups = new Map<
    string,
    { n: [number, number, number]; area: number }
  >();
  for (const t of triangles) {
    const [a, b, c] = [0, 1, 2].map((k) =>
      vertex(mesh, mesh.indices[3 * t + k]),
    );
    const n = cross(sub(b, a), sub(c, a));
    const area = Math.hypot(...n) / 2;
    if (!area) continue;
    const u: V = [n[0] / (2 * area), n[1] / (2 * area), n[2] / (2 * area)];
    if (u[1] < 0.5 || u[2] < 0.5) continue;
    const key = u.map((v) => Math.round(v * 20)).join(',');
    const g = groups.get(key) ?? { n: [0, 0, 0], area: 0 };
    for (let k = 0; k < 3; k++) g.n[k] += u[k] * area;
    g.area += area;
    groups.set(key, g);
  }
  const plate = [...groups.values()].sort((a, b) => b.area - a.area)[0];
  if (!plate) return;
  const normal = unit(plate.n);
  const right = unit(
    sub(
      [1, 0, 0],
      [normal[0] * normal[0], normal[1] * normal[0], normal[2] * normal[0]],
    ),
  );
  const up = cross(normal, right);
  const points = shellVertices(mesh, triangles).map((p) => ({
    u: dot(p, right),
    v: dot(p, up),
    w: dot(p, normal),
  }));
  const front = Math.max(...points.map((p) => p.w));
  const face = points.filter((p) => front - p.w < 0.02);
  const lo = [
    Math.min(...face.map((p) => p.u)),
    Math.min(...face.map((p) => p.v)),
  ];
  const hi = [
    Math.max(...face.map((p) => p.u)),
    Math.max(...face.map((p) => p.v)),
  ];
  const ring = points
    .filter((p) => front - p.w > 0.5 && front - p.w < 0.7)
    .sort((a, b) => a.u - b.u);
  const clusters: (typeof ring)[] = [];
  for (const p of ring) {
    const last = clusters[clusters.length - 1];
    if (last && p.u - last[last.length - 1].u < 0.35) last.push(p);
    else clusters.push([p]);
  }
  const wells = clusters.map((c) => {
    const u =
      (Math.min(...c.map((p) => p.u)) + Math.max(...c.map((p) => p.u))) / 2;
    const v =
      (Math.min(...c.map((p) => p.v)) + Math.max(...c.map((p) => p.v))) / 2;
    return {
      u,
      v,
      radius: Math.max(...c.map((p) => Math.hypot(p.u - u, p.v - v))),
    };
  });
  const cu = (lo[0] + hi[0]) / 2,
    cv = (lo[1] + hi[1]) / 2;
  const at = (k: number) => right[k] * cu + up[k] * cv + normal[k] * front;
  const center: V = [at(0), at(1), at(2)];
  return {
    normal,
    right,
    up,
    center,
    width: hi[0] - lo[0],
    height: hi[1] - lo[1],
    wells,
    cu,
    cv,
  };
}

export function measureJennerBackRack(
  { asset, studio }: Pick<IGalleryPrint, 'asset' | 'studio'>,
  body: Pick<IMiniatureBody, 'models'>,
  directory: string,
): IBackRack | undefined {
  if (asset.id !== BODY) return;
  const donor = body.models.find((m) => m.id === DONOR);
  if (!donor) return;
  const dMesh = stripMesh(
    readGalleryLevel(donor, 'studio', directory),
    G.Upper,
  );
  const fMesh = stripMesh(studio.original, G.Upper);
  const dTorso = torsoShell(dMesh),
    fTorso = torsoShell(fMesh);
  const top = Math.max(...dMesh.shells.map((s) => s.hi[2]));
  const packs = dMesh.shells.filter(
    (s) => s.hi[2] === top && s.hi[1] < 0 && s.lo[0] < 0 && s.hi[0] > 0,
  );
  if (!dTorso || !fTorso || packs.length !== 1) return;
  const fit = registerTorso(
    shellVertices(dMesh, dTorso.triangles),
    shellVertices(fMesh, fTorso.triangles),
    [
      fTorso.lo[0] - dTorso.lo[0],
      fTorso.hi[1] - dTorso.hi[1],
      fTorso.lo[2] - dTorso.lo[2],
    ],
  );
  if (
    !fit ||
    fit.median > MAX_RESIDUAL ||
    fit.rotation > MAX_ROTATION ||
    Math.abs(fit.x.s - 1) > 0.1
  )
    return;
  const plate = mouthPlate(dMesh, packs[0].triangles);
  // An SRM-4 rack shows four equal, evenly spaced mouths in one row.
  if (!plate || plate.wells.length !== 4) return;
  const { x } = fit;
  const forward = unit(rotate(x.q, plate.normal));
  return {
    center: mapPoint(x, plate.center),
    forward,
    width: plate.width * x.s,
    height: plate.height * x.s,
    wells: plate.wells.map((w) => ({
      x: (w.u - plate.cu) * x.s,
      z: (plate.cv - w.v) * x.s,
      radius: w.radius * x.s,
    })),
    registration: {
      scale: x.s,
      rotation: fit.rotation,
      medianResidual: fit.median,
    },
  };
}

/** The launcher housing on the rack: the bore frame with its heel just
 * inside the armour below the plate, and the plate's outline in seat units. */
export interface IRackPlacement {
  readonly frame: IFrame;
  readonly podFace: {
    readonly width: number;
    readonly height: number;
    readonly front: number;
  };
}

/** Keep the seat's scale. Level the plate across the body, then run the
 * housing from the mouth plate back along the bores into the armour. */
export function rackPlacement(
  seat: ISeatHardpoint,
  rack: IBackRack,
  surfaces: readonly IMiniatureSurface[],
): IRackPlacement | undefined {
  const { center, forward } = rack;
  const right = unit(
    sub(
      [1, 0, 0],
      [
        forward[0] * forward[0],
        forward[1] * forward[0],
        forward[2] * forward[0],
      ],
    ),
  );
  const up = cross(right, forward);
  const hits = rayHits(
    surfaces,
    center,
    [-forward[0], -forward[1], -forward[2]],
    G.Upper,
  ).filter((t) => t > 1e-6);
  if (!hits.length) return;
  const depth = Math.min(...hits);
  const { scale } = seat.anchor.rest;
  const back = depth + HEEL_INSET * scale;
  return {
    frame: {
      origin: [
        center[0] - forward[0] * back,
        center[1] - forward[1] * back,
        center[2] - forward[2] * back,
      ],
      forward,
      up,
      scale,
    },
    podFace: {
      width: rack.width / scale,
      height: rack.height / scale,
      front: depth / scale + HEEL_INSET,
    },
  };
}
