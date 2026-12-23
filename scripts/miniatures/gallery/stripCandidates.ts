/**
 * Candidate discovery in the converted pose. Outboard geometry must stand
 * proud of a supporting surface and fit the requested location. Paint alone
 * has no bearing on whether hardware can be removed.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { connectedVertices } from '../articulation';
import { crosses } from '../mounts/checks';
import { fusedLauncher } from './stripLaunchers';
import {
  attachedOnlyTo,
  shellTree,
  span,
  tapered,
  tip as shellTip,
} from './stripShellGeometry';

export function removalShortfall(
  {
    location,
    rear,
    openings,
  }: Pick<IRemoval, 'location' | 'rear' | 'openings'>,
  matched: number,
  count: number,
): string {
  const reason = openings ? 'strip-launcher' : 'strip-unresolved';
  return `${reason}:${location}:${rear ? 'rear' : 'front'}:${matched}/${count}`;
}

export interface IProtrusion {
  readonly shell: number;
  readonly kind: 'shell' | 'trim';
  readonly lo: FrameVec3;
  readonly hi: FrameVec3;
  /** A fused tray must match the stock weapon's exact tube count. */
  readonly openings?: number;
  /** Two tubes of a single mortar may need two caps at the same plane. */
  readonly twin?: boolean;
  /** A separately modeled lens or liner recessed inside this barrel. */
  readonly insert?: number;
  /** Intersection at the proposed collar, narrower than the projected
   * bounds of a pitched or splayed barrel. */
  readonly ring?: { readonly lo: FrameVec3; readonly hi: FrameVec3 };
}

/** Only a paired weapon can recover an outlying socket this way.
 * Its center misses the region but the outer edge crosses into it. */
export function edgeInRegion(
  p: IProtrusion,
  accepts: (piece: IProtrusion) => boolean,
  side: number,
): boolean {
  const x = side < 0 ? p.lo[0] : p.hi[0];
  return (
    !accepts(p) &&
    accepts({ ...p, lo: [x, p.lo[1], p.lo[2]], hi: [x, p.hi[1], p.hi[2]] })
  );
}

export interface ICandidate extends IProtrusion {
  /** Verified vertical pair with a third matching laser in the stock arm. */
  readonly stackedLens?: true;
  readonly center: FrameVec3;
  readonly width: number;
  readonly height: number;
  readonly reach: number;
  readonly support?: number;
  readonly fittings?: readonly number[];
}

/** Measure the nearest visible face behind the candidate, never the far
 * side of the same barrel. The caller can also probe the surrounding rim. */
export function frontFace(
  mesh: IStripMesh,
  skip: IProtrusion | undefined,
  x: number,
  z: number,
  sign: number,
  limit = Infinity,
): { depth: number; shell: number | undefined; triangle: number | undefined } {
  const { indices, positions: p } = mesh;
  const origin = mesh.shells.reduce(
    (d, s) => Math.max(d, sign > 0 ? s.hi[1] : -s.lo[1]),
    0,
  );
  const ray = new Ray(
    new Vector3(x, sign * (origin + 1), z),
    new Vector3(0, -sign, 0),
  );
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  let depth = -Infinity;
  let shell: number | undefined;
  let triangle: number | undefined;
  const { max, min } = Math;
  for (let i = 0; i < indices.length; i += 3) {
    const id = mesh.shellByTriangle[i / 3];
    if (skip && (id === skip.shell || id === skip.insert)) continue;
    const u = 3 * indices[i],
      v = 3 * indices[i + 1],
      w = 3 * indices[i + 2];
    if (
      x < min(p[u], p[v], p[w]) ||
      x > max(p[u], p[v], p[w]) ||
      z < min(p[u + 2], p[v + 2], p[w + 2]) ||
      z > max(p[u + 2], p[v + 2], p[w + 2])
    )
      continue;
    if (
      ray.intersectTriangle(
        a.fromArray(p, u),
        b.fromArray(p, v),
        c.fromArray(p, w),
        false,
        hit,
      ) &&
      sign * hit.y <= limit &&
      sign * hit.y > depth
    ) {
      depth = sign * hit.y;
      shell = id;
      triangle = i / 3;
    }
  }
  return { depth, shell, triangle };
}

/** Require the same exposed point after stripping the hardware. A wide
 * bounding box also enclosing the seat does not establish ownership. */
export function backs(
  mesh: IStripMesh,
  shell: IStripMesh['shells'][number],
  root: IRemoval,
): boolean {
  const [x, y, z] = root.center;
  if (!inBounds(x, y, z, shell)) return false;
  const hit = frontFace(mesh, undefined, x, z, 1);
  return (
    hit.shell === shell.id &&
    Math.abs(hit.depth - y) <= Math.min(root.width, root.height) * 1e-4
  );
}

/** Small, elongated projections only. Taller sections may be whole hands,
 * shoulders or limbs. A cross-section much thinner than its width is more
 * likely to be a fin, blade or armor rail than a muzzle. */
export function barrelShape(piece: IProtrusion, height: number): boolean {
  const { lo, hi } = piece.ring ?? piece;
  const w = hi[0] - lo[0],
    h = hi[2] - lo[2],
    l = piece.hi[1] - piece.lo[1],
    size = Math.max(w, h);
  const projected = Math.max(
    piece.hi[0] - piece.lo[0],
    piece.hi[2] - piece.lo[2],
  );
  // Broad arm cannons must have a distinctly longer bore than a forearm.
  const limit = l > size * 2.5 ? 0.125 : 0.095;
  return (
    size <= height * limit &&
    projected <= size * 1.2 + l * 0.48 &&
    Math.min(w, h) >= Math.max(height * 0.009, size * 0.38) &&
    l >= Math.max(height * 0.035, size * 1.15)
  );
}

/** A recessed lens or liner can be the first thing the support ray sees.
 * Require containment, a visible insert and an actual surrounding rim.
 * A caller with separate contact evidence can allow a tiny tip overhang.
 * The rear and transverse bounds always apply exactly. */
export function barrelInsert(
  mesh: IStripMesh,
  piece: IProtrusion,
  sign: number,
  tipAllowance = 0,
): number | undefined {
  const { lo, hi } = piece;
  const width = hi[0] - lo[0],
    height = hi[2] - lo[2];
  const size = Math.min(width, height);
  if (hi[1] - lo[1] < 2 * Math.max(width, height)) return;
  const tip = sign > 0 ? hi[1] : -lo[1];
  const x = (lo[0] + hi[0]) / 2,
    z = (lo[2] + hi[2]) / 2;
  const inserts = mesh.shells.filter(
    (s) =>
      s.id !== piece.shell &&
      s.hi[1] - s.lo[1] >= 0.7 * size &&
      tip - (sign > 0 ? s.hi[1] : -s.lo[1]) <= size * 0.15 &&
      shellTip(s, sign) <= tip + tipAllowance &&
      shellTip(s, -sign) <= (sign > 0 ? -lo[1] : hi[1]) &&
      [0, 2].every(
        (i) =>
          s.lo[i] >= lo[i] &&
          s.hi[i] <= hi[i] &&
          s.hi[i] - s.lo[i] >= size * 0.4 &&
          s.hi[i] - s.lo[i] <= (hi[i] - lo[i]) * 0.95 &&
          Math.abs((s.hi[i] + s.lo[i]) / 2 - (hi[i] + lo[i]) / 2) <=
            size * 0.08,
      ),
  );
  if (inserts.length !== 1) return;
  const insert = inserts[0];
  const bore = frontFace(mesh, undefined, x, z, sign);
  if (bore.shell !== insert.id || tip - bore.depth > size * 0.2) return;
  let hits = 0;
  for (const axis of [0, 2]) {
    for (const side of ['lo', 'hi'] as const) {
      const edge = insert[side][axis];
      const sample = edge + (piece[side][axis] - edge) * 0.25;
      const rim = frontFace(
        mesh,
        undefined,
        axis === 0 ? sample : x,
        axis === 2 ? sample : z,
        sign,
      );
      if (rim.shell === piece.shell && tip - rim.depth <= size * 0.35) hits++;
    }
  }
  return hits >= 3 ? insert.id : undefined;
}

export function barrelShells(
  mesh: IStripMesh,
  separate: readonly IProtrusion[],
  sign: number,
  height: number,
): IProtrusion[] {
  // Identify pairs before checking support. A liner cannot become a
  // stand-alone weapon because its own sleeve is missing a backing plate.
  const nested = new Set<number>();
  const barrels = separate
    .filter((p) => barrelShape(p, height))
    .flatMap((piece): IProtrusion[] => {
      const insert = barrelInsert(mesh, piece, sign);
      if (insert !== undefined) {
        nested.add(insert);
        return [{ ...piece, insert }];
      }
      const match = taperedInsert(mesh, piece, sign);
      if (!match) return [piece];
      const { core, offset } = match;
      nested.add(core.id);
      const pair = { ...piece, insert: core.id };
      const mount = supported(mesh, pair, sign, height);
      if (mount?.support === undefined) return [];
      const backing = mesh.shells[mount.support];
      if (
        [0, 2].some((i) => span(backing, i) <= piece.hi[i] - piece.lo[i]) ||
        !(offset
          ? attachedOnlyTo(mesh, core, [piece.shell, backing.id])
          : crosses(shellTree(mesh, core.id), shellTree(mesh, backing.id)))
      )
        return [];
      return [pair];
    });
  return barrels.filter((p) => !nested.has(p.shell));
}

/** A centered insert sits within the sleeve and intercepts its support ray.
 * A slightly offset core must be hidden by the sleeve along its own axis
 * and touch only the sleeve and its backing. */
export function taperedInsert(
  mesh: IStripMesh,
  piece: IProtrusion,
  sign: number,
): { core: IStripMesh['shells'][number]; offset: boolean } | undefined {
  const sleeve = mesh.shells[piece.shell];
  const length = span(sleeve, 1);
  if (length < 2 * Math.max(span(sleeve, 0), span(sleeve, 2))) return;
  const cores = mesh.shells.filter(
    (s) =>
      s !== sleeve &&
      span(s, 1) >= length * 0.6 &&
      shellTip(sleeve, sign) - shellTip(s, sign) >= length * 0.1 &&
      s.lo[1] >= sleeve.lo[1] &&
      s.hi[1] <= sleeve.hi[1] &&
      [0, 2].every((i) => {
        const width = span(sleeve, i);
        return (
          span(s, i) <= width * 0.65 &&
          s.lo[i] >= sleeve.lo[i] - width * 0.1 &&
          s.hi[i] <= sleeve.hi[i] + width * 0.1
        );
      }) &&
      tapered(mesh, s, sign),
  );
  if (cores.length !== 1) return;
  const core = cores[0];
  const x = (piece.lo[0] + piece.hi[0]) / 2;
  const z = (piece.lo[2] + piece.hi[2]) / 2;
  if (
    core.lo.every((v, i) => v >= sleeve.lo[i] && core.hi[i] <= sleeve.hi[i]) &&
    frontFace(mesh, piece, x, z, sign).shell === core.id &&
    crosses(shellTree(mesh, core.id), shellTree(mesh, sleeve.id))
  )
    return { core, offset: false };
  const cx = (core.lo[0] + core.hi[0]) / 2;
  const cz = (core.lo[2] + core.hi[2]) / 2;
  if (
    frontFace(mesh, undefined, cx, cz, sign).shell === sleeve.id &&
    frontFace(mesh, piece, cx, cz, sign).shell === core.id
  )
    return { core, offset: true };
}

/** A narrow lip can end just inside the four outside probes, especially
 * after simplification. At the barrel edge, require six of eight samples
 * on one backing shell, actual contact and a visible tip. */
function narrowSocket(
  mesh: IStripMesh,
  piece: IProtrusion,
  sign: number,
  bodyHeight: number,
  hit: ReturnType<typeof frontFace>,
): boolean {
  if (hit.shell === undefined || piece.insert !== undefined) return false;
  const barrel = mesh.shells[piece.shell];
  const backing = mesh.shells[hit.shell];
  const w = span(barrel, 0),
    h = span(barrel, 2);
  const size = Math.max(w, h);
  if (
    size > bodyHeight * 0.06 ||
    Math.min(w, h) < size * 0.7 ||
    span(barrel, 1) < 2.5 * size ||
    span(backing, 0) <= w ||
    span(backing, 2) <= h
  )
    return false;
  const x = (barrel.lo[0] + barrel.hi[0]) / 2;
  const z = (barrel.lo[2] + barrel.hi[2]) / 2;
  const tip = frontFace(mesh, undefined, x, z, sign);
  if (
    tip.shell !== barrel.id ||
    shellTip(barrel, sign) - tip.depth > size * 0.2
  )
    return false;
  let hits = 0;
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * i) / 4;
    const lip = frontFace(
      mesh,
      piece,
      x + w * 0.5 * Math.cos(angle),
      z + h * 0.5 * Math.sin(angle),
      sign,
    );
    if (
      lip.shell === backing.id &&
      Math.abs(lip.depth - hit.depth) <= size * 0.2
    )
      hits++;
  }
  return (
    hits >= 6 &&
    crosses(shellTree(mesh, barrel.id), shellTree(mesh, backing.id))
  );
}

export function supported(
  mesh: IStripMesh,
  piece: IProtrusion,
  sign: number,
  bodyHeight: number,
  plate = false,
): ICandidate | undefined {
  const { lo, hi } = piece.ring ?? piece;
  const x = (hi[0] + lo[0]) / 2,
    z = (hi[2] + lo[2]) / 2;
  const width = hi[0] - lo[0],
    height = hi[2] - lo[2];
  const tip = sign > 0 ? piece.hi[1] : -piece.lo[1],
    base = sign > 0 ? lo[1] : -hi[1];
  // A swept-back pod may sit entirely behind the waist bearing. Its
  // counted wells already establish the facing, while a generic cylinder
  // still has to project on the correct side of the bearing.
  if (!plate && tip < bodyHeight * 0.015) return;
  let collar = base;
  let support: number | undefined;
  if (piece.kind === 'shell') {
    const hit = frontFace(mesh, piece, x, z, sign);
    collar = hit.depth;
    support = hit.shell;
    if (collar < base - bodyHeight * 0.006 || tip - collar < bodyHeight * 0.002)
      return;
    if (
      !plate &&
      tip - collar <
        Math.max(0.022 * bodyHeight, 0.75 * Math.max(width, height))
    ) {
      // A lens can be almost completely buried inside a separate sleeve.
      // Require a real retaining lip on three sides of the exposed tip.
      const rim = [
        [width * 0.55, 0],
        [-width * 0.55, 0],
        [0, height * 0.55],
        [0, -height * 0.55],
      ];
      let hits = 0;
      for (const [dx, dz] of rim) {
        const d = frontFace(mesh, piece, x + dx, z + dz, sign).depth;
        if (Math.abs(d - collar) <= bodyHeight * 0.012) hits++;
      }
      if (hits < 3 && !narrowSocket(mesh, piece, sign, bodyHeight, hit)) return;
    }
  } else if (!plate) {
    // A fused barrel must emerge from a broader shoulder. Check the
    // supporting ring around the muzzle, so thin fingers, fins and spires
    // unsupported at this plane cannot be chopped into arbitrary stubs.
    const parent = mesh.shells[piece.shell];
    const size = Math.max(width, height);
    const supportLength = base - (sign > 0 ? parent.lo[1] : -parent.hi[1]);
    if (
      supportLength < size * 0.75 ||
      Math.max(parent.hi[0] - parent.lo[0], parent.hi[2] - parent.lo[2]) <
        size * 1.8
    )
      return;
    const rim = [
      [width * 0.62, 0],
      [-width * 0.62, 0],
      [0, height * 0.62],
      [0, -height * 0.62],
    ];
    let hits = 0;
    for (const [dx, dz] of rim) {
      const d = frontFace(
        mesh,
        undefined,
        x + dx,
        z + dz,
        sign,
        base + bodyHeight * 0.015,
      ).depth;
      if (Math.abs(d - base) <= bodyHeight * 0.034) hits++;
    }
    if (hits < 2) return;
  }
  if (
    piece.kind === 'trim' &&
    frontFace(mesh, undefined, x, z, sign).depth > tip + bodyHeight * 0.005
  )
    return;
  return {
    ...piece,
    support,
    center: [x, sign * collar, z],
    width,
    height,
    reach: tip - collar,
  };
}

interface IBox {
  lo: [number, number, number];
  hi: [number, number, number];
}
export interface ISlicePiece extends IBox {
  shell: number;
  ring: IBox;
  crossings: number;
  protected: boolean;
}

function include(p: IBox, x: number, y: number, z: number) {
  p.lo[0] = Math.min(p.lo[0], x);
  p.hi[0] = Math.max(p.hi[0], x);
  p.lo[1] = Math.min(p.lo[1], y);
  p.hi[1] = Math.max(p.hi[1], y);
  p.lo[2] = Math.min(p.lo[2], z);
  p.hi[2] = Math.max(p.hi[2], z);
}

/** Find pieces connected in front of a candidate plane. Include cut-edge
 * positions in their bounds, including when a low-poly tube has no vertices
 * near its base. The strict trim kernel rechecks connectivity when cutting. */
export function sliceHardware(
  mesh: IStripMesh,
  depth: number,
  sign: number,
  eligible: Uint8Array,
): ISlicePiece[] {
  const { indices, positions: p } = mesh;
  const ahead = (v: number) => sign * p[v * 3 + 1] > depth;
  // Other shells and faces behind the plane join nothing that is measured.
  const faces: number[] = [];
  for (let t = 0; t < indices.length; t += 3)
    if (
      eligible[mesh.shellByTriangle[t / 3]] &&
      (ahead(indices[t]) || ahead(indices[t + 1]) || ahead(indices[t + 2]))
    )
      faces.push(t);
  const near = new Uint32Array(3 * faces.length);
  faces.forEach((t, i) => near.set(indices.subarray(t, t + 3), 3 * i));
  const root = connectedVertices(p.length / 3, near, ahead);
  const pieces = new Map<number, ISlicePiece>();
  for (const t of faces) {
    const shell = mesh.shellByTriangle[t / 3];
    const first = ahead(indices[t])
      ? indices[t]
      : ahead(indices[t + 1])
        ? indices[t + 1]
        : indices[t + 2];
    const id = root(first);
    let s = pieces.get(id);
    if (!s) {
      s = {
        shell,
        lo: [Infinity, Infinity, Infinity],
        hi: [-Infinity, -Infinity, -Infinity],
        ring: {
          lo: [Infinity, Infinity, Infinity],
          hi: [-Infinity, -Infinity, -Infinity],
        },
        crossings: 0,
        protected: false,
      };
      pieces.set(id, s);
    }
    if (mesh.protectedFaces.has(t / 3)) s.protected = true;
    for (let j = 0; j < 3; j++) {
      const a = indices[t + j] * 3,
        b = indices[t + ((j + 1) % 3)] * 3;
      const da = sign * p[a + 1] - depth,
        db = sign * p[b + 1] - depth;
      if (da >= 0) include(s, p[a], p[a + 1], p[a + 2]);
      if (da > 0 !== db > 0) {
        const r = da / (da - db);
        const x = p[a] + r * (p[b] - p[a]),
          z = p[a + 2] + r * (p[b + 2] - p[a + 2]);
        include(s, x, sign * depth, z);
        include(s.ring, x, sign * depth, z);
        s.crossings++;
      }
    }
  }
  return [...pieces.values()];
}

/** A single mortar module can share a receiver across two equal bores. Only
 * join them where we actually find a narrow, connected common collar. */
export function twinMortar(
  mesh: IStripMesh,
  a: ICandidate,
  b: ICandidate,
  sign: number,
  bodyHeight: number,
): ICandidate | undefined {
  const gap = Math.abs(a.center[0] - b.center[0]);
  const pitch = bodyHeight / 80;
  if (
    a.kind !== 'trim' ||
    b.kind !== 'trim' ||
    a.shell !== b.shell ||
    Math.abs(a.center[2] - b.center[2]) > pitch * 0.35 ||
    Math.abs(a.center[1] - b.center[1]) > pitch * 0.35 ||
    Math.abs(a.width - b.width) > pitch * 0.35 ||
    Math.abs(a.height - b.height) > pitch * 0.35 ||
    Math.abs(a.reach - b.reach) > pitch * 0.35 ||
    gap < a.width ||
    gap > 1.8 * a.width
  )
    return;
  const eligible = new Uint8Array(mesh.shells.length);
  eligible[a.shell] = 1;
  const tip = sign * a.center[1] + a.reach;
  let pair: ISlicePiece[] | undefined;
  for (let i = 1; i <= 8; i++) {
    const d = sign * a.center[1] - pitch * i;
    const tips = sliceHardware(mesh, d, sign, eligible).filter(
      (p) =>
        !p.protected &&
        p.crossings >= 3 &&
        Math.abs((sign > 0 ? p.hi[1] : -p.lo[1]) - tip) < pitch * 0.2,
    );
    if (tips.length === 2) {
      pair = tips;
      continue;
    }
    const joint = tips.find(
      (p) =>
        p.lo[0] < Math.min(a.center[0], b.center[0]) &&
        p.hi[0] > Math.max(a.center[0], b.center[0]),
    );
    if (!joint) continue;
    // Stay on the muzzle side of the joint where possible. This keeps
    // the receiver and its original seams behind the two separate caps.
    const { shell } = joint;
    const cut = pair?.[0] ?? joint;
    if (pair) {
      include(cut, ...pair[1].lo);
      include(cut, ...pair[1].hi);
      include(cut.ring, ...pair[1].ring.lo);
      include(cut.ring, ...pair[1].ring.hi);
    }
    const { lo, hi, ring } = cut;
    const width = ring.hi[0] - ring.lo[0],
      height = ring.hi[2] - ring.lo[2];
    if (
      width < gap ||
      width > gap * 2.6 ||
      height < 0.6 * a.height ||
      height > a.height * 2.2
    )
      return;
    return {
      kind: 'trim',
      shell,
      lo,
      hi,
      ring,
      width,
      height,
      twin: !!pair,
      reach: tip - sign * ring.lo[1],
      center: [
        (ring.lo[0] + ring.hi[0]) / 2,
        ring.lo[1],
        (ring.lo[2] + ring.hi[2]) / 2,
      ],
    };
  }
}

/** A raised detail beside a muzzle must clear the selection on this
 * shell. Expanding the box would peel away neighboring armor. */
export function clearTrimBox(
  part: ISlicePiece,
  layer: readonly ISlicePiece[],
): boolean {
  return !layer.some(
    (n) =>
      n !== part &&
      n.shell === part.shell &&
      n.lo[0] <= part.hi[0] &&
      n.hi[0] >= part.lo[0] &&
      n.lo[2] <= part.hi[2] &&
      n.hi[2] >= part.lo[2],
  );
}

export function fusedHardware(
  mesh: IStripMesh,
  sign: number,
  height: number,
  launchers: ReadonlySet<number>,
): IProtrusion[] {
  const candidates: IProtrusion[] = [];
  const eligible = new Uint8Array(mesh.shells.length);
  let tip = 0;
  for (const { id, lo, hi } of mesh.shells) {
    if (Math.max(hi[0] - lo[0], hi[2] - lo[2]) <= height * 0.095) continue;
    eligible[id] = 1;
    tip = Math.max(tip, sign > 0 ? hi[1] : -lo[1]);
  }
  // Sweep from the chassis towards the muzzle. The first viable plane
  // retains the shortest collar. Never propose the same muzzle twice.
  const pitch = height / 80;
  const atDepth = (depth: number) => sliceHardware(mesh, depth, sign, eligible);
  const end = tip - (launchers.size ? 0.003 : 0.035) * height;
  for (let d = 0.01 * pitch; d < end; d += pitch) {
    const layer = atDepth(d);
    for (const part of layer) {
      const { shell, lo, hi, ring, protected: shield, crossings } = part;
      if (shield || crossings < 3) continue;
      const tray = launchers.size
        ? fusedLauncher(part, layer, launchers, sign, pitch, atDepth)
        : undefined;
      const piece: IProtrusion = tray ?? { kind: 'trim', shell, lo, hi, ring };
      if (!tray && !barrelShape(piece, height)) continue;
      if (!tray && !clearTrimBox(part, layer)) continue;
      const x = (lo[0] + hi[0]) / 2,
        z = (lo[2] + hi[2]) / 2;
      if (
        candidates.some(
          (c) =>
            c.shell === shell &&
            c.openings === piece.openings &&
            x >= c.lo[0] &&
            x <= c.hi[0] &&
            z >= c.lo[2] &&
            z <= c.hi[2],
        )
      )
        continue;
      candidates.push(piece);
    }
  }
  return candidates;
}
