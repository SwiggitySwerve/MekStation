/**
 * Rigid-body rest for the prone posture.
 *
 * A rigid figure lies still on a plane only on a face of its 3D convex hull,
 * and only when its centre of mass stands over that face. So the rule is:
 * build the hull of every drawn vertex, keep the faces that hold the centre
 * of mass, and choose among them.
 *
 * A face qualifies as lying when the body's up axis lies within 45° of the
 * ground: never upright, never on its head. Among those no taller than the
 * standing figure, the kind decides, in this order:
 *
 * 1. face down with the legs on the ground;
 * 2. face down;
 * 3. face up, on its back;
 * 4. on its side;
 *
 * then, within a kind, the face nearest a plain fall of
 * `PRONE_NOMINAL_PITCH_DEG`. A figure that stands lower than every lying
 * rest (a quad, a squat walker) takes its lowest one. The figure is then
 * turned about the vertical so its head end, the direction from the centre
 * of mass to the eyes, points along the unit's facing.
 *
 * The hull is built on a 65,535-step grid per axis, on which every
 * orientation test is exact in float64, so it needs no tolerance; each face
 * is then measured again on the unsnapped vertices.
 *
 * Pure and deterministic.
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

/** A vector in model space or in rest space (z up). */
export type RestVector = readonly [number, number, number];

/** Images in rest space of the model's x, y and z axes. */
export interface IRestFrame {
  readonly x: RestVector;
  readonly y: RestVector;
  readonly z: RestVector;
}

export enum ProneRestKind {
  FaceDownLegs = 'face-down-legs',
  FaceDown = 'face-down',
  FaceUp = 'face-up',
  Side = 'side',
}

/** Preferred kinds of rest, best first. */
export const PRONE_REST_PREFERENCE: readonly ProneRestKind[] = [
  ProneRestKind.FaceDownLegs,
  ProneRestKind.FaceDown,
  ProneRestKind.FaceUp,
  ProneRestKind.Side,
];

/** Largest angle, in degrees, between the body's up axis and the ground. */
export const PRONE_MAX_UP_TILT_DEG = 45;
/** Pitch of a plain fall, the tie-break within a kind. */
export const PRONE_NOMINAL_PITCH_DEG = 84;
/** Legs count as touching within this share of the figure's height. */
export const PRONE_LEG_CONTACT_SHARE = 0.02;
/**
 * A rest reads as fallen when it is no taller than this share of the
 * standing figure: a quad on its nose or tail, or a biped on its back with
 * its legs in the air, stands taller.
 */
export const PRONE_MAX_HEIGHT_SHARE = 1;
/** Least distance, as a share of the figure's size, by which the centre of mass must stand inside its support. */
export const PRONE_MIN_MARGIN_SHARE = 1e-3;

const HULL_GRID = 65535;
const DEG = Math.PI / 180;
const UP = [0, 0, 1] as const;

const dot = (a: RestVector, b: RestVector) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: RestVector, b: RestVector): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub = (a: ArrayLike<number>, b: ArrayLike<number>): RestVector => [
  a[0]! - b[0]!,
  a[1]! - b[1]!,
  a[2]! - b[2]!,
];
const unit = (v: RestVector): RestVector => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** A hull triangle, outward, over indices into the input points. */
export interface IHullTriangle {
  readonly v: readonly [number, number, number];
  /** Exact outward normal on the snapped grid. */
  readonly normal: readonly [number, number, number];
}

export interface IConvexHull {
  readonly triangles: readonly IHullTriangle[];
  /** Snapped coordinates per input point, in grid steps. */
  readonly grid: Int32Array;
  readonly origin: RestVector;
  readonly step: number;
}

interface IBuildFace extends IHullTriangle {
  readonly offset: number;
  outside: number[];
  alive: boolean;
}

/**
 * Convex hull of `points` (x, y, z triples) snapped to a grid of
 * `HULL_GRID` steps along the longest axis. Returns the snapped grid too.
 * Undefined when the points are flat.
 */
export function convexHull(points: ArrayLike<number>): IConvexHull | undefined {
  const count = Math.floor(points.length / 3);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 3 * count; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, points[i]!);
    hi[i % 3] = Math.max(hi[i % 3]!, points[i]!);
  }
  const size = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  if (!(size > 0) || !Number.isFinite(size)) return undefined;
  const step = size / HULL_GRID;
  const grid = new Int32Array(3 * count);
  for (let i = 0; i < 3 * count; i++)
    grid[i] = Math.round((points[i]! - lo[i % 3]!) / step);
  // One representative per grid cell.
  const cells = new Map<number, number>();
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const k =
      (grid[3 * i]! * (HULL_GRID + 1) + grid[3 * i + 1]!) * (HULL_GRID + 1) +
      grid[3 * i + 2]!;
    if (!cells.has(k)) {
      cells.set(k, i);
      ids.push(i);
    }
  }
  const G = (i: number, k: number) => grid[3 * i + k]!;
  const diff = (i: number, j: number): [number, number, number] => [
    G(i, 0) - G(j, 0),
    G(i, 1) - G(j, 1),
    G(i, 2) - G(j, 2),
  ];
  // With coordinates below 2^16 every product here is exact in float64.
  const dotG = (n: RestVector, i: number) =>
    n[0] * G(i, 0) + n[1] * G(i, 1) + n[2] * G(i, 2);
  const farthest = (measure: (i: number) => number) => {
    let best = -1,
      far = 0;
    for (const i of ids) {
      const m = measure(i);
      if (m > far) {
        far = m;
        best = i;
      }
    }
    return best;
  };

  // Seeds: the most distant pair of axis extremes, the point farthest from
  // their line, then the point farthest from their plane.
  const ext: number[] = [];
  for (let k = 0; k < 3; k++) {
    let [a, b] = [ids[0]!, ids[0]!];
    for (const i of ids) {
      if (G(i, k) < G(a, k)) a = i;
      if (G(i, k) > G(b, k)) b = i;
    }
    ext.push(a, b);
  }
  let [i0, i1, far] = [ext[0]!, ext[0]!, 0];
  for (const a of ext)
    for (const b of ext) {
      const d = diff(a, b);
      const l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      if (l > far) {
        far = l;
        i0 = a;
        i1 = b;
      }
    }
  if (!far) return undefined;
  const line = diff(i1, i0);
  const i2 = farthest((i) => Math.hypot(...cross3(line, diff(i, i0))));
  if (i2 < 0) return undefined;
  const base = cross3(line, diff(i2, i0));
  const i3 = farthest((i) => Math.abs(dot(base, diff(i, i0))));
  if (i3 < 0) return undefined;

  const faces: IBuildFace[] = [];
  const edges = new Map<number, IBuildFace>();
  const key = (a: number, b: number) => a * count + b;
  const make = (a: number, b: number, c: number): IBuildFace => {
    const normal = cross3(diff(b, a), diff(c, a));
    const f: IBuildFace = {
      v: [a, b, c],
      normal,
      offset: dotG(normal, a),
      outside: [],
      alive: true,
    };
    faces.push(f);
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ])
      edges.set(key(p!, q!), f);
    return f;
  };
  const above = (f: IBuildFace, i: number) => dotG(f.normal, i) - f.offset;
  const d3 = diff(i3, i0);
  const flip = dot(base, d3) > 0;
  const [a, b, c] = flip ? [i0, i2, i1] : [i0, i1, i2];
  const start = [make(a, b, c), make(a, i3, b), make(b, i3, c), make(c, i3, a)];
  const assign = (i: number, from: readonly IBuildFace[]) => {
    let pick: IBuildFace | undefined,
      best = 0;
    for (const f of from) {
      const h = above(f, i);
      const d = h > 0 ? h / Math.hypot(...f.normal) : 0;
      if (d > best) {
        best = d;
        pick = f;
      }
    }
    pick?.outside.push(i);
  };
  for (const i of ids)
    if (i !== i0 && i !== i1 && i !== i2 && i !== i3) assign(i, start);

  const pending = start.filter((f) => f.outside.length);
  while (pending.length) {
    const face = pending.pop()!;
    if (!face.alive || !face.outside.length) continue;
    let eye = face.outside[0]!;
    for (const i of face.outside)
      if (above(face, i) > above(face, eye)) eye = i;
    // Faces that see the eye, strictly, and the horizon around them.
    const seen = new Map<IBuildFace, boolean>([[face, true]]);
    const visible: IBuildFace[] = [face];
    const horizon: Array<readonly [number, number]> = [];
    for (let k = 0; k < visible.length; k++) {
      const f = visible[k]!;
      for (let e = 0; e < 3; e++) {
        const [u, w] = [f.v[e]!, f.v[(e + 1) % 3]!];
        const g = edges.get(key(w, u))!;
        let sees = seen.get(g);
        if (sees === undefined) {
          sees = above(g, eye) > 0;
          seen.set(g, sees);
          if (sees) visible.push(g);
        }
        if (!sees) horizon.push([u, w]);
      }
    }
    const orphans: number[] = [];
    for (const f of visible) {
      f.alive = false;
      for (const i of f.outside) if (i !== eye) orphans.push(i);
      f.outside = [];
      for (let e = 0; e < 3; e++) {
        const k = key(f.v[e]!, f.v[(e + 1) % 3]!);
        if (edges.get(k) === f) edges.delete(k);
      }
    }
    const made = horizon.map(([u, w]) => make(u, w, eye));
    for (const i of orphans) assign(i, made);
    for (const f of made) if (f.outside.length) pending.push(f);
  }
  const origin: RestVector = [lo[0]!, lo[1]!, lo[2]!];
  return { triangles: faces.filter((f) => f.alive), grid, origin, step };
}

type Point2 = readonly [number, number];

/** Counter-clockwise hull of 2D points (Andrew's monotone chain); collinear points dropped. */
function hull2(points: readonly Point2[]): Point2[] {
  const s = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (s.length < 3) return s;
  const turn = (o: Point2, a: Point2, b: Point2) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const chain = (order: readonly Point2[]) => {
    const out: Point2[] = [];
    for (const p of order) {
      while (out.length >= 2 && turn(out.at(-2)!, out.at(-1)!, p) <= 0)
        out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...chain(s), ...chain([...s].reverse())];
}

/** Signed distance of q inside a counter-clockwise convex polygon; −∞ when it has no area. */
function insideBy(poly: readonly Point2[], q: Point2): number {
  if (poly.length < 3) return -Infinity;
  let d = Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const t = (ex * (q[1] - a[1]) - ey * (q[0] - a[0])) / Math.hypot(ex, ey);
    d = Math.min(d, t);
  });
  return d;
}

/** A face of the hull the figure could lie on. */
export interface IRestCandidate {
  /** Model-space direction that ends up pointing straight down. */
  readonly down: RestVector;
  /** Undefined when the figure would not lie: on its feet or on its head. */
  readonly kind: ProneRestKind | undefined;
  /** How far the centre of mass stands inside the support polygon (negative: outside). */
  readonly margin: number;
  /** Height of the lowest leg vertex above the ground. */
  readonly legClearance: number;
  /** Height of the resting figure as a share of its standing height. */
  readonly heightShare: number;
  /** Closeness to a plain fall of this kind, 1 at best. */
  readonly score: number;
}

/** Kind of rest when `down` points at the ground, or undefined when the figure would not lie. */
export function restKind(
  down: RestVector,
  legsTouch: boolean,
): ProneRestKind | undefined {
  const [x, y, z] = down;
  // Upright or on its head: the up axis stands more than 45° off the ground.
  if (Math.abs(z) > Math.sin(PRONE_MAX_UP_TILT_DEG * DEG) + 1e-12)
    return undefined;
  const heading = Math.abs(Math.atan2(x, y));
  if (heading <= Math.PI / 4)
    return legsTouch ? ProneRestKind.FaceDownLegs : ProneRestKind.FaceDown;
  if (heading >= (3 * Math.PI) / 4) return ProneRestKind.FaceUp;
  return ProneRestKind.Side;
}

/** The down direction of a plain fall of this kind. */
function idealDown(kind: ProneRestKind, down: RestVector): RestVector {
  const s = Math.sin(PRONE_NOMINAL_PITCH_DEG * DEG),
    c = Math.cos(PRONE_NOMINAL_PITCH_DEG * DEG);
  if (kind === ProneRestKind.FaceUp) return [0, -s, -c];
  if (kind === ProneRestKind.Side) return [Math.sign(down[0]) * s, 0, -c];
  return [0, s, -c];
}

/**
 * Every face of the convex hull of `points` that holds the centre of mass,
 * measured on the unsnapped points. `lower` flags leg vertices.
 */
export function restCandidates(
  points: ArrayLike<number>,
  lower: ArrayLike<number | boolean>,
  centre: RestVector,
): IRestCandidate[] {
  const hull = convexHull(points);
  if (!hull || !centre.every(Number.isFinite)) return [];
  const count = Math.floor(points.length / 3);
  const P = (i: number, k: number) => points[3 * i + k]!;
  const pt = (i: number): RestVector => [P(i, 0), P(i, 1), P(i, 2)];
  const dotP = (v: RestVector, i: number) =>
    v[0] * P(i, 0) + v[1] * P(i, 1) + v[2] * P(i, 2);
  let top = -Infinity,
    bottom = Infinity;
  for (let i = 0; i < count; i++) {
    top = Math.max(top, P(i, 2));
    bottom = Math.min(bottom, P(i, 2));
  }
  const standing = top - bottom;
  const size = hull.step * HULL_GRID;
  const tolerance = 2 * hull.step;
  const out: IRestCandidate[] = [];
  const g = centre.map((v, k) => (v - hull.origin[k]!) / hull.step);
  const at = (i: number) => hull.grid.subarray(3 * i, 3 * i + 3);
  for (const t of hull.triangles) {
    const ng = unit(t.normal);
    // Cheap test on the snapped triangle: the centre's projection lies in it
    // or within the snapping tolerance of it.
    const c = t.v.map(at);
    const inside = c.every((a, e) => {
      const edge = sub(c[(e + 1) % 3]!, a);
      return !(dot(cross3(edge, sub(g, a)), ng) / Math.hypot(...edge) < -4);
    });
    if (!inside) continue;
    // The plane of the triangle's unsnapped corners, unless snapping turned
    // it noticeably; it lies on the true face where the snapped one may not.
    const [ia, ib, ic] = t.v.map(pt);
    const real = cross3(sub(ib!, ia!), sub(ic!, ia!));
    const rl = Math.hypot(...real);
    const n = rl > 0 && dot(real, ng) > 0.999 * rl ? unit(real) : ng;
    // Coplanar triangles of one hull face give one candidate.
    if (out.some((o) => dot(o.down, n) > 1 - 1e-9)) continue;
    // On the real points: the support plane, its contacts, and the margin.
    let support = -Infinity;
    for (let i = 0; i < count; i++) support = Math.max(support, dotP(n, i));
    const e1 = unit(Math.abs(n[0]) < 0.9 ? [0, -n[2], n[1]] : [n[2], 0, -n[0]]);
    const e2 = cross3(n, e1);
    const contacts: Point2[] = [];
    let legTop = -Infinity,
      back = Infinity;
    for (let i = 0; i < count; i++) {
      const h = dotP(n, i);
      if (lower[i]) legTop = Math.max(legTop, h);
      back = Math.min(back, h);
      if (support - h <= tolerance) contacts.push([dotP(e1, i), dotP(e2, i)]);
    }
    const margin = insideBy(hull2(contacts), [
      dot(e1, centre),
      dot(e2, centre),
    ]);
    if (!(margin >= PRONE_MIN_MARGIN_SHARE * size)) continue;
    const legClearance = support - legTop;
    const kind = restKind(
      n,
      legClearance <= PRONE_LEG_CONTACT_SHARE * standing,
    );
    out.push({
      down: n,
      kind,
      margin,
      legClearance,
      heightShare: (support - back) / standing,
      score: kind ? dot(n, idealDown(kind, n)) : -1,
    });
  }
  return out;
}

/**
 * The preferred lying rest: among rests low enough to read as fallen, the
 * best kind and then the plainest fall; when none is that low, the lowest.
 */
export function chooseRest(
  candidates: readonly IRestCandidate[],
  preference: readonly ProneRestKind[] = PRONE_REST_PREFERENCE,
): IRestCandidate | undefined {
  const rank = (c: IRestCandidate) =>
    c.kind === undefined ? -1 : preference.indexOf(c.kind);
  const low = (c: IRestCandidate) => c.heightShare <= PRONE_MAX_HEIGHT_SHARE;
  const better = (c: IRestCandidate, best: IRestCandidate): boolean => {
    if (low(c) !== low(best)) return low(c);
    if (!low(c)) return c.heightShare < best.heightShare;
    if (rank(c) !== rank(best)) return rank(c) < rank(best);
    return c.score > best.score;
  };
  let best: IRestCandidate | undefined;
  for (const c of candidates)
    if (rank(c) >= 0 && (!best || better(c, best))) best = c;
  return best;
}

/**
 * Frame that turns the model's `down` direction straight down and turns the
 * figure about the vertical so the model direction `head` (by default up)
 * points along rest-space +y, the unit's facing. A head direction within
 * 10° of `down` gives way to the up axis.
 */
export function restFrame(down: RestVector, head: RestVector = UP): IRestFrame {
  const flat = (v: RestVector): RestVector => {
    const k = dot(v, down);
    return [v[0] - k * down[0], v[1] - k * down[1], v[2] - k * down[2]];
  };
  let raw = flat(head);
  if (!(Math.hypot(...raw) >= Math.sin(10 * DEG) * Math.hypot(...head)))
    raw = flat(UP);
  const h = unit(raw);
  const [nx, ny, nz] = down;
  const a = cross3(down, h);
  return { x: [a[0], h[0], -nx], y: [a[1], h[1], -ny], z: [a[2], h[2], -nz] };
}

/**
 * Prone rest of a figure: its frame and the chosen face, or undefined when
 * its points have no hull or no face holds the centre of mass. `head` is a
 * point on the head (the eyes); the direction from the centre of mass to it
 * is turned to the unit's facing, so a quad's nose leads as a biped's head
 * does.
 */
export function proneRest(
  points: ArrayLike<number>,
  lower: ArrayLike<number | boolean>,
  centre: RestVector,
  head?: RestVector,
): { readonly frame: IRestFrame; readonly rest: IRestCandidate } | undefined {
  const rest = chooseRest(restCandidates(points, lower, centre));
  if (!rest) return undefined;
  const toward: RestVector = head
    ? [head[0] - centre[0], head[1] - centre[1], head[2] - centre[2]]
    : UP;
  const usable = toward.every(Number.isFinite) && Math.hypot(...toward) > 0;
  return { frame: restFrame(rest.down, usable ? toward : UP), rest };
}

/** The frame of a pure forward pitch; same rotation as the posture pitch. */
export function pitchFrame(deg: number): IRestFrame {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return { x: [1, 0, 0], y: [0, c, -s], z: [0, s, c] };
}

export function applyFrame(
  f: IRestFrame,
  v: RestVector,
): [number, number, number] {
  return [
    v[0] * f.x[0] + v[1] * f.y[0] + v[2] * f.z[0],
    v[0] * f.x[1] + v[1] * f.y[1] + v[2] * f.z[1],
    v[0] * f.x[2] + v[1] * f.y[2] + v[2] * f.z[2],
  ];
}
