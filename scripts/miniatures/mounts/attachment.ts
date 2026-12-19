/**
 * Attachment readings for placed mount hardware, judged piece by piece
 * rather than for the seat as a whole:
 *
 * - Connection: every piece (module, carrier, bracket child, fixture) meets
 *   its own declared parent, and the chain reaches the seat's support shell
 *   and the simplified body of its pose group. A sibling never stands in for
 *   a parent. The seat's occupant and fixtures may reach the armour through
 *   one another, but only through a piece that itself reaches it.
 * - Bedding: along the seat's outward axis, how much of the bearing face of
 *   each piece that sits on the body lies on the local armour. A face held
 *   open above the armour, buried too deep in it, or over no armour at all
 *   is a miss and stays in the denominator. A weapon set deep into a port
 *   is socketed, held by the armour around it, and bears; mounting
 *   hardware sunk that deep is buried.
 * - Stand-off: how far the seat's hardware reaches outward from the armour
 *   under it, weapons and mounting hardware apart, and how much less it
 *   would reach if the whole seat were turned a quarter turn about its bore.
 *
 * Distances are source units (the print's own units, as recipes measure
 * seats). Report only: the build does not call this yet.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import type {
  IPlacedPiece,
  IPlacedPiecesSeat,
  IPreparedLevel,
} from './assemble';
import type { MountLevel } from './geometry';
import type { ILoadedSource } from './source';

import { placeSeatPieces } from './assemble';
import { crosses, measureContact, meshTree } from './checks';
import {
  CarrierKind,
  rotation,
  type IAssembly,
  type IMountRecipe,
  type ISeat,
  type Vec3,
} from './contract';

export interface IAttachmentTolerances {
  /** Spacing of the sample columns across the seat, source units. */
  readonly spacing: number;
  /** A bearing face this far above the armour still rests on it. */
  readonly seam: number;
  /** The largest share of a piece's own depth, in one column, that may lie
   * below the armour. Deeper, the face is buried rather than bedded. */
  readonly recessShare: number;
  /** A gap this small still counts as contact between two pieces. */
  readonly touch: number;
  /** A body surface this close beyond the hardware's outer end is the
   * simplified skin it sits on, not body that covers it. */
  readonly cover: number;
}

export const ATTACHMENT_TOLERANCES: IAttachmentTolerances = {
  spacing: 0.1,
  seam: 0.1,
  recessShare: 0.75,
  touch: 0.02,
  cover: 0.5,
};

/** A weapon piece shows a stock weapon: a bare module, or a housing that
 * draws in its place. Brackets, covers and fixtures are mounting hardware. */
export enum PieceRole {
  Weapon = 'weapon',
  Hardware = 'hardware',
}

export const pieceRole = (piece: Pick<IPlacedPiece, 'kind'>): PieceRole =>
  !piece.kind || piece.kind === CarrierKind.Housing
    ? PieceRole.Weapon
    : PieceRole.Hardware;

/** The seat frame axis the armour faces, in the seat's own terms. */
export enum SeatAxis {
  PlusRight = '+right',
  MinusRight = '-right',
  PlusForward = '+forward',
  MinusForward = '-forward',
  PlusUp = '+up',
  MinusUp = '-up',
}

/** Where stand-off is measured from: the median armour under the body
 * pieces, or the seat origin when no armour lies under them. */
export enum StandOffDatum {
  Armour = 'armour',
  Origin = 'origin',
}

export interface IBedding {
  /** Sample columns under the bearing pieces, each the same area. */
  readonly columns: number;
  readonly bedded: number;
  /** The bearing face is more than `seam` above the armour. */
  readonly open: number;
  /** Mounting hardware with more than `recessShare` of its depth below
   * the armour. */
  readonly buried: number;
  /** A weapon set deeper than `recessShare` into the armour: a port, or an
   * emitter inside a printed housing. The armour around it holds it, so it
   * bears; its stand-off shows how much of it still shows. */
  readonly socketed: number;
  /** No armour along the column. */
  readonly bare: number;
  /** The strict share, `(bedded + socketed) / columns`: mounting hardware
   * sunk deeper than `recessShare` is a miss, as review section 6 asks (a
   * deep burial fails). Zero without columns. */
  readonly share: number;
  /** Median armour height above the bearing face, where armour exists. */
  readonly medianDepth?: number;
  /** The seated share, `(bedded + socketed + buried) / columns`: every
   * column where the piece touches or enters the armour, so only open and
   * bare columns miss. A housing sunk into the armour is seated, as the
   * owner's flush rule asks. Zero without columns. */
  readonly seatedShare: number;
  /** `(socketed + buried) / columns`: the columns sunk deeper than
   * `recessShare`, weapons and hardware alike. Zero without columns. */
  readonly sunkShare: number;
  /** Median armour height above the bearing face over the sunk columns
   * alone. */
  readonly sunkMedianDepth?: number;
}

export interface IPieceAttachment {
  readonly path: string;
  /** Declared parent piece; absent for a piece on the body seat. */
  readonly parent?: string;
  readonly role: PieceRole;
  /** Touches its declared parent: the parent piece, or for a piece on the
   * body seat both the support shell and the simplified pose group. */
  readonly meets: boolean;
  /** What it reaches the armour through: `support`, or a piece path. */
  readonly via?: string;
  readonly connected: boolean;
  readonly support?: { readonly raw: boolean; readonly prepared: boolean };
  readonly bedding?: { readonly raw: IBedding; readonly prepared: IBedding };
}

export interface IStandOff {
  readonly datum: StandOffDatum;
  /** Furthest outward reach above the datum, by role. */
  readonly weapon?: number;
  readonly hardware?: number;
  readonly peak: number;
  /** Outer surface minus the armour beneath it, per column with armour. */
  readonly localMedian?: number;
  readonly localMax?: number;
  /** Depth of all the hardware along the outward axis, and the least depth
   * of the same hardware turned a quarter turn about the seat's bore. */
  readonly extent: number;
  readonly turned: number;
  readonly turnExcess: number;
  /** Square root of the hardware's footprint area across the armour. */
  readonly size: number;
  /** `peak / size`. */
  readonly ratio: number;
}

export interface ISeatAttachment {
  readonly seat: string;
  readonly group: MechPartGroup;
  readonly level: MountLevel;
  readonly outward: {
    readonly axis: SeatAxis;
    readonly vector: Vec3;
    /** The winning axis's share of the bearing area summed over all six
     * axes; zero when the hardware stands above the skin along none. */
    readonly clarity: number;
  };
  readonly pieces: readonly IPieceAttachment[];
  readonly connected: boolean;
  readonly unconnected: readonly string[];
  /** Against the print's support shell, and against the simplified pose
   * group near the seat. */
  readonly bedding: { readonly raw: IBedding; readonly prepared: IBedding };
  readonly standOff: IStandOff;
}

// ---------------------------------------------------------------------------
// Vectors and the seat's local frame

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Outward axis `n` with tangents `a × b = n`, so a triangle's winding
 * shows which way it faces along `n`. */
interface IFrameAxes {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly n: Vec3;
}

function seatAxes(seat: ISeat): ReadonlyMap<SeatAxis, IFrameAxes> {
  const [r, f, u] = rotation(seat.rest);
  return new Map([
    [SeatAxis.PlusRight, { n: r, a: f, b: u }],
    [SeatAxis.MinusRight, { n: neg(r), a: u, b: f }],
    [SeatAxis.PlusForward, { n: f, a: u, b: r }],
    [SeatAxis.MinusForward, { n: neg(f), a: r, b: u }],
    [SeatAxis.PlusUp, { n: u, a: r, b: f }],
    [SeatAxis.MinusUp, { n: neg(u), a: f, b: r }],
  ]);
}

interface ILocal extends IFrameAxes {
  readonly origin: Vec3;
  readonly unit: number;
}

/** Body triangles, nine coordinates each, into seat-local source units. */
function toLocal(body: Float64Array, frame: ILocal): Float64Array {
  const out = new Float64Array(body.length);
  const { origin, a, b, n, unit } = frame;
  for (let k = 0; k < body.length; k += 3) {
    const d: Vec3 = [
      body[k] - origin[0],
      body[k + 1] - origin[1],
      body[k + 2] - origin[2],
    ];
    out[k] = dot(d, a) / unit;
    out[k + 1] = dot(d, b) / unit;
    out[k + 2] = dot(d, n) / unit;
  }
  return out;
}

function meshTriangles(mesh: readonly IMiniatureSurface[]): Float64Array {
  const count = mesh.reduce((n, s) => n + s.indices.length, 0);
  const out = new Float64Array(count * 3);
  let k = 0;
  for (const { positions, indices } of mesh)
    for (const i of indices)
      for (let c = 0; c < 3; c++) out[k++] = positions[3 * i + c];
  return out;
}

// ---------------------------------------------------------------------------
// Columns along the outward axis

interface IHit {
  readonly w: number;
  /** The triangle faces +n by its winding. */
  readonly up: boolean;
}

const cellKey = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Triangles bucketed by their footprint across the outward axis. */
class ColumnIndex {
  private readonly cells = new Map<number, number[]>();
  constructor(
    private readonly tris: Float64Array,
    private readonly cell: number,
  ) {
    for (let t = 0; t < tris.length; t += 9) {
      const us = [tris[t], tris[t + 3], tris[t + 6]];
      const vs = [tris[t + 1], tris[t + 4], tris[t + 7]];
      const i0 = Math.floor(Math.min(...us) / cell),
        i1 = Math.floor(Math.max(...us) / cell);
      const j0 = Math.floor(Math.min(...vs) / cell),
        j1 = Math.floor(Math.max(...vs) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const key = cellKey(i, j);
          const list = this.cells.get(key);
          if (list) list.push(t);
          else this.cells.set(key, [t]);
        }
    }
  }

  /** Every crossing of the line through (u, v) along the outward axis,
   * ascending, with shared-edge duplicates removed. */
  hits(u: number, v: number): IHit[] {
    const list =
      this.cells.get(
        cellKey(Math.floor(u / this.cell), Math.floor(v / this.cell)),
      ) ?? [];
    const t3 = this.tris;
    const out: IHit[] = [];
    for (const t of list) {
      const au = t3[t],
        av = t3[t + 1],
        aw = t3[t + 2];
      const bu = t3[t + 3] - au,
        bv = t3[t + 4] - av,
        bw = t3[t + 5] - aw;
      const cu = t3[t + 6] - au,
        cv = t3[t + 7] - av,
        cw = t3[t + 8] - aw;
      const d = bu * cv - cu * bv;
      if (Math.abs(d) < 1e-14) continue;
      const pu = u - au,
        pv = v - av;
      const s = (pu * cv - cu * pv) / d;
      const r = (bu * pv - pu * bv) / d;
      if (s < -1e-9 || r < -1e-9 || s + r > 1 + 1e-9) continue;
      out.push({ w: aw + s * bw + r * cw, up: d > 0 });
    }
    out.sort((x, y) => x.w - y.w);
    return out.filter(
      (h, k) =>
        k === 0 ||
        Math.abs(h.w - out[k - 1].w) > 1e-7 ||
        h.up !== out[k - 1].up,
    );
  }
}

/** The outermost solid run of a piece along one column. */
interface IColumn {
  readonly entry: number;
  readonly exit: number;
}

interface IFootprint {
  readonly columns: ReadonlyMap<number, IColumn>;
  readonly centres: ReadonlyMap<number, readonly [number, number]>;
  readonly lo: number;
  readonly hi: number;
}

/** Sample a piece on the column grid. Each column is resolved into solid
 * runs by entry and exit crossings, so overlapping primitives and parts
 * that wrap behind the armour do not hide the outer bearing face. */
function footprint(tris: Float64Array, h: number): IFootprint {
  let uLo = Infinity,
    uHi = -Infinity,
    vLo = Infinity,
    vHi = -Infinity,
    lo = Infinity,
    hi = -Infinity;
  for (let k = 0; k < tris.length; k += 3) {
    uLo = Math.min(uLo, tris[k]);
    uHi = Math.max(uHi, tris[k]);
    vLo = Math.min(vLo, tris[k + 1]);
    vHi = Math.max(vHi, tris[k + 1]);
    lo = Math.min(lo, tris[k + 2]);
    hi = Math.max(hi, tris[k + 2]);
  }
  const index = new ColumnIndex(tris, 4 * h);
  const sampled: { key: number; u: number; v: number; hits: IHit[] }[] = [];
  let lowestUp = 0;
  for (let i = Math.ceil(uLo / h - 0.5); (i + 0.5) * h <= uHi; i++)
    for (let j = Math.ceil(vLo / h - 0.5); (j + 0.5) * h <= vHi; j++) {
      const u = (i + 0.5) * h,
        v = (j + 0.5) * h;
      const hits = index.hits(u, v);
      if (!hits.length) continue;
      lowestUp += hits[0].up ? 1 : -1;
      sampled.push({ key: cellKey(i, j), u, v, hits });
    }
  // The lowest crossing of a closed solid is an entry, whatever the winding.
  const entersUp = lowestUp > 0;
  const columns = new Map<number, IColumn>();
  const centres = new Map<number, readonly [number, number]>();
  for (const { key, u, v, hits } of sampled) {
    let depth = 0,
      start = 0,
      outer: IColumn | undefined;
    for (const hit of hits)
      if (hit.up === entersUp) {
        if (depth++ === 0) start = hit.w;
      } else if (depth > 0 && --depth === 0)
        outer = { entry: start, exit: hit.w };
    if (depth > 0) outer = { entry: start, exit: hits[hits.length - 1].w };
    columns.set(
      key,
      outer ?? { entry: hits[0].w, exit: hits[hits.length - 1].w },
    );
    centres.set(key, [u, v]);
  }
  return { columns, centres, lo, hi };
}

function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ---------------------------------------------------------------------------
// Cached body surfaces

const supportBodies = new WeakMap<IPreparedLevel, Map<number, Float64Array>>();
const groupBodies = new WeakMap<
  IPreparedLevel,
  Map<MechPartGroup, Float64Array>
>();
const armourIndexes = new WeakMap<IPreparedLevel, Map<string, ColumnIndex>>();

function memo<K, T>(
  store: WeakMap<IPreparedLevel, Map<K, T>>,
  prepared: IPreparedLevel,
  key: K,
  make: () => T,
): T {
  let map = store.get(prepared);
  if (!map) store.set(prepared, (map = new Map()));
  if (!map.has(key)) map.set(key, make());
  return map.get(key)!;
}

/** The support shell of the print, mapped to body units. */
const supportBody = (
  prepared: IPreparedLevel,
  source: ILoadedSource,
  shell: number,
) =>
  memo(supportBodies, prepared, shell, () => {
    const { triangles } = source.shells[shell];
    const out = new Float64Array(triangles.length * 9);
    let k = 0;
    for (const t of triangles)
      for (let c = 0; c < 3; c++) {
        const i = 3 * source.indices[t * 3 + c];
        const p = source.positions;
        out.set(prepared.toBody([p[i], p[i + 1], p[i + 2]]), k);
        k += 3;
      }
    return out;
  });

const groupBody = (prepared: IPreparedLevel, group: MechPartGroup) =>
  memo(groupBodies, prepared, group, () =>
    meshTriangles(prepared.base.filter((s) => s.group === group)),
  );

// ---------------------------------------------------------------------------
// Outward axis

/** The support shell indexed for columns along one seat axis. */
function supportIndex(
  prepared: IPreparedLevel,
  source: ILoadedSource,
  seat: ISeat,
  axis: SeatAxis,
  frame: ILocal,
  h: number,
): ColumnIndex {
  return memo(
    armourIndexes,
    prepared,
    ['raw', seat.support, seat.id, axis].join('|'),
    () =>
      new ColumnIndex(
        toLocal(supportBody(prepared, source, seat.support), frame),
        4 * h,
      ),
  );
}

/** The simplified pose group indexed for columns along one seat axis. */
function groupIndex(
  prepared: IPreparedLevel,
  seat: ISeat,
  axis: SeatAxis,
  frame: ILocal,
  h: number,
): ColumnIndex {
  return memo(
    armourIndexes,
    prepared,
    ['group', seat.parent, seat.id, axis].join('|'),
    () =>
      new ColumnIndex(toLocal(groupBody(prepared, seat.parent), frame), 4 * h),
  );
}

/** The seat axis whose armour the hardware rests on: for each of the six
 * seat axes, the area of columns where the hardware reaches down to the
 * support's outer skin and stands above it. Along the true outward axis
 * that is the whole bearing footprint. Along the inward axis the hardware
 * lies inside the far skin; along a tangent, only the thin slice that is
 * sunk into the armour counts, however far a barrel runs past it; under an
 * overhang the hardware does not reach the skin above it. Area rather than
 * volume, so a long barrel cannot outvote the face it is mounted on. The
 * hardware's outer end must also be open to the outside: no surface of its
 * pose group lies beyond it, so a gun through a thin support plate is not
 * read as facing out of its back into the torso. Neither winding nor where
 * the hardware's centre falls enters the choice, so a buried port is judged
 * like a proud pod. */
function outwardAxis(
  prepared: IPreparedLevel,
  source: ILoadedSource,
  seat: ISeat,
  hardware: Float64Array,
  tolerances: IAttachmentTolerances,
): ISeatAttachment['outward'] & { readonly frame: ILocal } {
  const { spacing: h, seam, cover } = tolerances;
  const scores: [SeatAxis, number, ILocal][] = [];
  for (const [axis, axes] of seatAxes(seat)) {
    const frame: ILocal = {
      ...axes,
      origin: seat.rest.origin,
      unit: prepared.unit,
    };
    const local = toLocal(hardware, frame);
    const armour = supportIndex(prepared, source, seat, axis, frame, h);
    const body = groupIndex(prepared, seat, axis, frame, h);
    const own = new ColumnIndex(local, 4 * h);
    let uLo = Infinity,
      uHi = -Infinity,
      vLo = Infinity,
      vHi = -Infinity;
    for (let k = 0; k < local.length; k += 3) {
      uLo = Math.min(uLo, local[k]);
      uHi = Math.max(uHi, local[k]);
      vLo = Math.min(vLo, local[k + 1]);
      vHi = Math.max(vHi, local[k + 1]);
    }
    let area = 0;
    for (let i = Math.ceil(uLo / h - 0.5); (i + 0.5) * h <= uHi; i++)
      for (let j = Math.ceil(vLo / h - 0.5); (j + 0.5) * h <= vHi; j++) {
        const u = (i + 0.5) * h,
          v = (j + 0.5) * h;
        const mine = own.hits(u, v);
        if (!mine.length) continue;
        const skin = armour.hits(u, v);
        if (!skin.length) continue;
        const top = skin[skin.length - 1].w;
        const end = mine[mine.length - 1].w;
        if (mine[0].w > top + seam || end <= top) continue;
        const beyond = body.hits(u, v);
        if (beyond.length && beyond[beyond.length - 1].w > end + cover)
          continue;
        area++;
      }
    scores.push([axis, area * h * h, frame]);
  }
  const total = scores.reduce((n, s) => n + s[1], 0);
  const [axis, top, frame] = scores.reduce((best, s) =>
    s[1] > best[1] ? s : best,
  );
  return {
    axis,
    vector: frame.n,
    clarity: total > 0 ? top / total : 0,
    frame,
  };
}

// ---------------------------------------------------------------------------
// Contact between pieces

type ITree = ReturnType<typeof meshTree>;
const triangle = new Triangle(),
  closest = new Vector3();

function vertexNear(
  points: readonly Vector3[],
  other: readonly [Vector3, Vector3, Vector3],
  tol: number,
): boolean {
  triangle.set(other[0], other[1], other[2]);
  return points.some(
    (p) => triangle.closestPointToPoint(p, closest).distanceTo(p) <= tol,
  );
}

/** Any vertex of one mesh within `tol` of the other's surface. Catches
 * coincident faces, which a crossing test can miss. */
function near(a: ITree, b: ITree, tol: number): boolean {
  if (!a.box.clone().expandByScalar(tol).intersectsBox(b.box)) return false;
  if (!a.items) return near(a.l!, b, tol) || near(a.r!, b, tol);
  if (!b.items) return near(a, b.l!, tol) || near(a, b.r!, tol);
  for (const x of a.items)
    for (const y of b.items)
      if (
        x.box.clone().expandByScalar(tol).intersectsBox(y.box) &&
        (vertexNear(x.pts, y.pts, tol) || vertexNear(y.pts, x.pts, tol))
      )
        return true;
  return false;
}

// ---------------------------------------------------------------------------
// Readings

function emptyCounts() {
  return { columns: 0, bedded: 0, open: 0, buried: 0, socketed: 0, bare: 0 };
}

function finishBedding(
  counts: ReturnType<typeof emptyCounts>,
  depths: readonly number[],
  sunkDepths: readonly number[],
): IBedding {
  const medianDepth = median(depths);
  const sunkMedianDepth = median(sunkDepths);
  const ofColumns = (n: number) => (counts.columns ? n / counts.columns : 0);
  return {
    ...counts,
    share: counts.columns
      ? (counts.bedded + counts.socketed) / counts.columns
      : 0,
    ...(medianDepth === undefined ? {} : { medianDepth }),
    seatedShare: ofColumns(counts.bedded + counts.socketed + counts.buried),
    sunkShare: ofColumns(counts.socketed + counts.buried),
    ...(sunkMedianDepth === undefined ? {} : { sunkMedianDepth }),
  };
}

/** Measure one placed seat at one detail level. */
export function measureSeatAttachment(
  prepared: IPreparedLevel,
  source: ILoadedSource,
  placed: IPlacedPiecesSeat,
  tolerances: IAttachmentTolerances = ATTACHMENT_TOLERANCES,
): ISeatAttachment {
  const { seat, pieces } = placed;
  const { unit } = prepared;
  const h = tolerances.spacing;

  // Connection.
  const trees = pieces.map((p) => meshTree(p.mesh));
  const touches = (i: number, j: number) =>
    crosses(trees[i], trees[j]) ||
    near(trees[i], trees[j], tolerances.touch * unit);
  const support = pieces.map((p) =>
    p.parent
      ? undefined
      : measureContact(prepared, source, { seat, mesh: p.mesh }),
  );
  const meets: boolean[] = pieces.map((p, i) => {
    if (!p.parent) return support[i]!.raw && support[i]!.prepared;
    const parent = pieces.findIndex((q) => q.path === p.parent);
    return parent >= 0 && touches(i, parent);
  });
  const via: (string | undefined)[] = pieces.map(() => undefined);
  const onBody = pieces.flatMap((p, i) => (p.parent ? [] : [i]));
  for (const i of onBody) if (meets[i]) via[i] = 'support';
  for (let grew = true; grew; ) {
    grew = false;
    for (const i of onBody)
      if (via[i] === undefined) {
        const j = onBody.find((k) => via[k] !== undefined && touches(i, k));
        if (j !== undefined) {
          via[i] = pieces[j].path;
          grew = true;
        }
      }
  }
  const connected = new Map<string, boolean>();
  const resolve = (i: number): boolean => {
    const p = pieces[i];
    if (connected.has(p.path)) return connected.get(p.path)!;
    let ok: boolean;
    if (!p.parent) ok = via[i] !== undefined;
    else {
      const parent = pieces.findIndex((q) => q.path === p.parent);
      ok = meets[i] && parent >= 0 && resolve(parent);
      if (ok) via[i] = p.parent;
    }
    connected.set(p.path, ok);
    return ok;
  };
  pieces.forEach((_, i) => resolve(i));

  // The local frame along the armour's outward axis.
  const bodies = pieces.map((p) => meshTriangles(p.mesh));
  const all = new Float64Array(bodies.reduce((n, b) => n + b.length, 0));
  bodies.reduce((k, b) => (all.set(b, k), k + b.length), 0);
  const outward = outwardAxis(prepared, source, seat, all, tolerances);
  const { frame } = outward;
  const local = bodies.map((b) => toLocal(b, frame));
  const prints = local.map((l) => footprint(l, h));
  const rawIndex = supportIndex(prepared, source, seat, outward.axis, frame, h);
  const bodyIndex = groupIndex(prepared, seat, outward.axis, frame, h);
  const rawArmour = new Map<number, number | undefined>();
  const rawAt = (key: number, [u, v]: readonly [number, number]) => {
    if (!rawArmour.has(key)) {
      const hits = rawIndex.hits(u, v);
      rawArmour.set(key, hits.length ? hits[hits.length - 1].w : undefined);
    }
    return rawArmour.get(key);
  };

  // Datum: the median armour under the pieces that sit on the body.
  const under: number[] = [];
  for (const i of onBody)
    for (const [key, centre] of prints[i].centres) {
      const a = rawAt(key, centre);
      if (a !== undefined) under.push(a);
    }
  const datumValue = median(under);
  const datum =
    datumValue === undefined ? StandOffDatum.Origin : StandOffDatum.Armour;
  const base = datumValue ?? 0;
  const lo = Math.min(...prints.map((p) => p.lo));
  const hi = Math.max(...prints.map((p) => p.hi));
  const slab = hi - lo + h;
  const groupAt = (centre: readonly [number, number]) => {
    const hits = bodyIndex
      .hits(centre[0], centre[1])
      .filter((x) => Math.abs(x.w - base) <= slab);
    return hits.length ? hits[hits.length - 1].w : undefined;
  };

  // Bedding of the pieces that sit on the body.
  const classify = (
    counts: ReturnType<typeof emptyCounts>,
    depths: number[],
    sunkDepths: number[],
    column: IColumn,
    armour: number | undefined,
    role: PieceRole,
  ) => {
    counts.columns++;
    if (armour === undefined) return void counts.bare++;
    const depth = armour - column.entry;
    depths.push(depth);
    if (depth < -tolerances.seam) counts.open++;
    else if (depth <= tolerances.recessShare * (column.exit - column.entry))
      counts.bedded++;
    else {
      sunkDepths.push(depth);
      if (role === PieceRole.Weapon) counts.socketed++;
      else counts.buried++;
    }
  };
  const seatRaw = emptyCounts(),
    seatPrepared = emptyCounts();
  const seatRawDepths: number[] = [],
    seatPreparedDepths: number[] = [];
  const seatRawSunk: number[] = [],
    seatPreparedSunk: number[] = [];
  const bedding = pieces.map((p, i) => {
    if (p.parent) return undefined;
    const raw = emptyCounts(),
      prep = emptyCounts();
    const rawDepths: number[] = [],
      prepDepths: number[] = [];
    const rawSunk: number[] = [],
      prepSunk: number[] = [];
    const role = pieceRole(p);
    for (const [key, column] of prints[i].columns) {
      const centre = prints[i].centres.get(key)!;
      const a = rawAt(key, centre),
        g = groupAt(centre);
      classify(raw, rawDepths, rawSunk, column, a, role);
      classify(prep, prepDepths, prepSunk, column, g, role);
      classify(seatRaw, seatRawDepths, seatRawSunk, column, a, role);
      classify(
        seatPrepared,
        seatPreparedDepths,
        seatPreparedSunk,
        column,
        g,
        role,
      );
    }
    return {
      raw: finishBedding(raw, rawDepths, rawSunk),
      prepared: finishBedding(prep, prepDepths, prepSunk),
    };
  });

  // Stand-off.
  const reach = (role: PieceRole) => {
    const his = prints.filter((_, i) => pieceRole(pieces[i]) === role);
    return his.length ? Math.max(...his.map((p) => p.hi)) - base : undefined;
  };
  const weapon = reach(PieceRole.Weapon),
    hardware = reach(PieceRole.Hardware);
  const outer = new Map<number, number>();
  const centres = new Map<number, readonly [number, number]>();
  for (const p of prints)
    for (const [key, column] of p.columns) {
      outer.set(key, Math.max(outer.get(key) ?? -Infinity, column.exit));
      centres.set(key, p.centres.get(key)!);
    }
  const proud: number[] = [];
  for (const [key, exit] of outer) {
    const a = rawAt(key, centres.get(key)!);
    if (a !== undefined) proud.push(exit - a);
  }
  // A quarter turn about the bore f maps the outward reach onto the
  // directions f (f·n) ± (f × n), in the local frame where n = (0, 0, 1).
  const bore = seat.rest.forward;
  const f: Vec3 = [dot(bore, frame.a), dot(bore, frame.b), dot(bore, frame.n)];
  const side = cross3(f, [0, 0, 1]);
  const depthAlong = (d: Vec3) => {
    let low = Infinity,
      high = -Infinity;
    for (const l of local)
      for (let k = 0; k < l.length; k += 3) {
        const x = l[k] * d[0] + l[k + 1] * d[1] + l[k + 2] * d[2];
        low = Math.min(low, x);
        high = Math.max(high, x);
      }
    return high - low;
  };
  const extent = hi - lo;
  const turned = Math.min(
    ...[1, -1].map((s) =>
      depthAlong(
        [0, 1, 2].map((k) => f[k] * f[2] + s * side[k]) as unknown as Vec3,
      ),
    ),
  );
  const peak = Math.max(weapon ?? -Infinity, hardware ?? -Infinity);
  const size = Math.sqrt(outer.size) * h;
  const localMedian = median(proud);

  const readings: IPieceAttachment[] = pieces.map((p, i) => ({
    path: p.path,
    ...(p.parent ? { parent: p.parent } : {}),
    role: pieceRole(p),
    meets: meets[i],
    ...(via[i] === undefined ? {} : { via: via[i] }),
    connected: connected.get(p.path)!,
    ...(support[i] ? { support: support[i] } : {}),
    ...(bedding[i] ? { bedding: bedding[i] } : {}),
  }));
  return {
    seat: seat.id,
    group: seat.parent,
    level: prepared.level,
    outward: {
      axis: outward.axis,
      vector: outward.vector,
      clarity: outward.clarity,
    },
    pieces: readings,
    connected: readings.every((r) => r.connected),
    unconnected: readings.filter((r) => !r.connected).map((r) => r.path),
    bedding: {
      raw: finishBedding(seatRaw, seatRawDepths, seatRawSunk),
      prepared: finishBedding(
        seatPrepared,
        seatPreparedDepths,
        seatPreparedSunk,
      ),
    },
    standOff: {
      datum,
      ...(weapon === undefined ? {} : { weapon }),
      ...(hardware === undefined ? {} : { hardware }),
      peak,
      ...(localMedian === undefined
        ? {}
        : { localMedian, localMax: Math.max(...proud) }),
      extent,
      turned,
      turnExcess: Math.max(0, extent - turned),
      size,
      ratio: size > 0 ? peak / size : 0,
    },
  };
}

/** Every placed seat of one assembly at one detail level. */
export function measureAssemblyAttachment(
  recipe: IMountRecipe,
  prepared: IPreparedLevel,
  source: ILoadedSource,
  assembly: IAssembly,
  tolerances: IAttachmentTolerances = ATTACHMENT_TOLERANCES,
): ISeatAttachment[] {
  return placeSeatPieces(
    recipe,
    prepared,
    assembly.occupants,
    assembly.cleared,
  ).map((placed) =>
    measureSeatAttachment(prepared, source, placed, tolerances),
  );
}
