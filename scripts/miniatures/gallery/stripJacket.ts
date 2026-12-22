/**
 * A single liner can sit inside a fixed jacket, including a three-bore
 * hyper-assault Gauss rifle. A front cut of the jacket would remove armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ICandidate, IProtrusion, ISlicePiece } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { barrelAxis, barrelSupport } from './barrelAxis';
import { frontFace, sliceHardware, supported } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { attachedOnlyTo, shellTree, span, tip } from './stripShellGeometry';

// Only claim a clearance radius as far as the opposed rays in bore().
const PROBE_OFFSET = 0.2;

/** A recessed center must be visible between the opposed edges of each
 * bore. Opposite rays cancel the slope of an oblique, flat end cap. */
function bore(
  mesh: IStripMesh,
  liner: IProtrusion,
  p: ISlicePiece,
  sign: number,
  height: number,
): ICandidate | undefined {
  if (p.protected || p.crossings < 3) return;
  const lo: FrameVec3 = [p.lo[0], sign > 0 ? liner.lo[1] : p.lo[1], p.lo[2]];
  const hi: FrameVec3 = [p.hi[0], sign > 0 ? p.hi[1] : liner.hi[1], p.hi[2]];
  const fit = supported(mesh, { ...liner, lo, hi }, sign, height);
  if (!fit) return;
  const {
    width: w,
    height: h,
    center: [x, , z],
  } = fit;
  if (Math.min(w, h) < Math.max(w, h) * 0.65) return;
  const hits = [
    [0, 0],
    [-PROBE_OFFSET, 0],
    [PROBE_OFFSET, 0],
    [0, -PROBE_OFFSET],
    [0, PROBE_OFFSET],
  ].map(([a, b]) => frontFace(mesh, undefined, x + a * w, z + b * h, sign));
  if (hits.some((hit) => hit.shell !== liner.shell)) return;
  const [middle, left, right, bottom, top] = hits.map((hit) => hit.depth);
  if (
    Math.max(left + right, bottom + top) / 2 - middle <=
    Math.min(w, h) * 0.015
  )
    return;
  return fit;
}

function rearCollar(
  mesh: IStripMesh,
  main: IStripMesh['shells'][number],
  jacket: number,
  plane: number,
  sign: number,
  hull?: number,
) {
  const collars = mesh.shells.filter(
    (s) =>
      s.id !== jacket &&
      s.id !== hull &&
      tip(s, sign) < plane &&
      tip(s, sign) > -tip(main, -sign) &&
      [0, 2].every((i) => s.lo[i] < main.lo[i] && s.hi[i] > main.hi[i]),
  );
  if (collars.length === 1) return collars[0];
}

/** Check the rear collar and every additional shell before removing the
 * liner. The inner struts may disappear entirely during simplification. */
function fittings(
  mesh: IStripMesh,
  liner: IProtrusion,
  jacket: ICandidate,
  hull: number,
  sign: number,
): number[] | undefined {
  const main = mesh.shells[liner.shell];
  const collar = rearCollar(
    mesh,
    main,
    jacket.shell,
    sign * jacket.center[1],
    sign,
    hull,
  );
  if (!collar) return;
  const rods = mesh.shells.filter(
    (s) =>
      s !== main &&
      s.lo.every((v, i) => v > main.lo[i] && s.hi[i] < main.hi[i]),
  );
  if (rods.length !== 0 && rods.length !== 3) return;
  if (
    rods.some(
      (r) =>
        span(r, 1) < span(main, 1) * 0.4 ||
        Math.max(span(r, 0), span(r, 2)) >
          Math.min(span(main, 0), span(main, 2)) * 0.4 ||
        r.triangles.some((t) => mesh.protectedFaces.has(t)) ||
        !attachedOnlyTo(mesh, r, [main.id]),
    )
  )
    return;
  const ids = rods.map((r) => r.id);
  if (
    !attachedOnlyTo(mesh, main, [jacket.shell, collar.id, ...ids]) ||
    !attachedOnlyTo(mesh, collar, [main.id, jacket.shell, hull]) ||
    !attachedOnlyTo(mesh, mesh.shells[jacket.shell], [main.id, collar.id, hull])
  )
    return;
  return ids;
}

/** Only for a single side-torso hyper Gauss. Keep the short, separate
 * hull fitting in place. Neither its color nor its reach selects a gun. */
export function tripleLiner(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  barrels: readonly IProtrusion[],
  sign: number,
  height: number,
): ICandidate | undefined {
  const trims = candidates.filter((c) => c.kind === 'trim');
  if (trims.length !== 1 || trims[0].openings) return;
  const jacket = trims[0];
  const eligible = barrels.filter((p) => {
    const s = mesh.shells[p.shell];
    const width = Math.max(span(s, 0), span(s, 2));
    return (
      p.kind === 'shell' &&
      p.insert === undefined &&
      span(s, 1) > width * 3 &&
      -tip(s, -sign) < sign * jacket.center[1] &&
      Math.abs(tip(s, sign) - sign * jacket.center[1] - jacket.reach) <
        width * 0.22 &&
      [0, 2].every((i) => s.lo[i] > jacket.lo[i] && s.hi[i] < jacket.hi[i])
    );
  });
  if (eligible.length !== 1) return;
  const liner = eligible[0];
  const rivals = candidates.filter(
    (c) => c !== jacket && c.shell !== liner.shell,
  );
  if (rivals.length !== 1) return;
  const rib = rivals[0];
  if (
    rib.support === undefined ||
    rib.support === jacket.shell ||
    rib.hi[2] >= jacket.lo[2] ||
    rib.hi[1] - rib.lo[1] > Math.max(rib.width, rib.height) * 1.6 ||
    rib.insert !== undefined ||
    rib.fittings ||
    barrelAxis(mesh, rib, sign) ||
    barrelSupport(mesh, rib, sign) ||
    !attachedOnlyTo(mesh, mesh.shells[rib.shell], [rib.support])
  )
    return;

  const measured = tripleLinerFace(mesh, liner, jacket.shell, sign, height);
  if (!measured) return;
  const rods = fittings(mesh, liner, jacket, rib.support, sign);
  if (rods) return { ...measured.assembly, fittings: rods };
}

interface ITripleLinerFace {
  readonly assembly: ICandidate;
  readonly faces: readonly {
    readonly center: FrameVec3;
    readonly radius: number;
  }[];
}

/** Re-read the same three recessed apertures when binding the stock
 * piece. Replaying the exact jacket also rules out a shifted support. */
export function tripleLinerFace(
  mesh: IStripMesh,
  liner: IProtrusion,
  jacket: number,
  sign: number,
  height: number,
): ITripleLinerFace | undefined {
  const enabled = new Uint8Array(mesh.shells.length);
  enabled[liner.shell] = 1;
  const main = mesh.shells[liner.shell];
  const depth = tip(main, sign) - span(main, 0) * 0.5;
  const mouths = sliceHardware(mesh, depth, sign, enabled);
  if (mouths.length !== 3) return;
  const faces = mouths.map((m) => bore(mesh, liner, m, sign, height));
  if (!faces.every((f): f is ICandidate => f?.support === jacket)) return;
  const centers = faces.map((f) => f.center);
  const gaps = centers.map(([x, , z], i) => {
    const next = centers[(i + 1) % 3];
    return Math.hypot(x - next[0], z - next[2]);
  });
  const pitch = Math.max(...gaps);
  if (
    Math.min(...gaps) < pitch * 0.9 ||
    faces.some(
      (f) =>
        Math.min(f.width, f.height) < pitch * 0.45 ||
        Math.max(f.width, f.height) > pitch * 0.9,
    )
  )
    return;
  // Measure the actual seat between the three bore centers. The overall
  // box includes the other end of a pitched barrel, shifting the contact.
  const xs = centers.map((p) => p[0]),
    zs = centers.map((p) => p[2]);
  const ring = {
    lo: [Math.min(...xs), main.lo[1], Math.min(...zs)],
    hi: [Math.max(...xs), main.hi[1], Math.max(...zs)],
  } as const;
  const seat = supported(mesh, { ...liner, ring }, sign, height);
  if (!seat || seat.support !== jacket || seat.reach > pitch * 0.5) return;
  const extent = (i: number) =>
    Math.max(...mouths.map((p) => p.hi[i])) -
    Math.min(...mouths.map((p) => p.lo[i]));
  const assembly = { ...seat, width: extent(0), height: extent(2) };
  // The final dimensions must not sweep any neighboring stud into removal.
  if (nestedTubes(mesh, assembly, sign).length) return;
  return {
    assembly,
    faces: faces.map(({ center, width, height }) => ({
      center,
      radius: Math.min(width, height) * PROBE_OFFSET,
    })),
  };
}

/** A rail spanning the rear collar can stay only if it is physically
 * anchored there after the liner is removed. */
function retainedRail(
  mesh: IStripMesh,
  liner: ICandidate,
  jacket: number,
  plane: number,
  sign: number,
): boolean {
  const main = mesh.shells[liner.shell];
  const collar = rearCollar(mesh, main, jacket, plane, sign);
  if (!collar) return false;
  const rails = mesh.shells.filter(
    (s) =>
      -tip(s, -sign) < tip(collar, sign) &&
      tip(s, sign) > plane &&
      tip(s, sign) < tip(main, sign) &&
      span(s, 1) > 4 * Math.max(span(s, 0), span(s, 2)) &&
      [0, 2].every(
        (i) =>
          span(s, i) < span(main, i) * 0.65 &&
          s.hi[i] > main.lo[i] &&
          s.lo[i] < main.hi[i],
      ),
  );
  return (
    rails.length === 1 &&
    attachedOnlyTo(mesh, rails[0], [main.id, collar.id]) &&
    attachedOnlyTo(mesh, main, [jacket, collar.id, rails[0].id]) &&
    crosses(shellTree(mesh, collar.id), shellTree(mesh, jacket))
  );
}

type Bounds = Pick<IProtrusion, 'lo' | 'hi'>;

function mirrors(a: Bounds, b: Bounds, tolerance: number): boolean {
  return (
    Math.abs(a.lo[0] + b.hi[0]) <= tolerance &&
    Math.abs(a.hi[0] + b.lo[0]) <= tolerance &&
    [1, 2].every(
      (i) =>
        Math.abs(a.lo[i] - b.lo[i]) <= tolerance &&
        Math.abs(a.hi[i] - b.hi[i]) <= tolerance,
    )
  );
}

function surrounds(outer: Bounds, inner: Bounds): boolean {
  return [0, 2].every((i) => {
    const width = outer.hi[i] - outer.lo[i];
    const bore = inner.hi[i] - inner.lo[i];
    return (
      inner.lo[i] > outer.lo[i] &&
      inner.hi[i] < outer.hi[i] &&
      bore > width * 0.3 &&
      bore < width * 0.7 &&
      Math.abs(inner.lo[i] + inner.hi[i] - outer.lo[i] - outer.hi[i]) <
        width * 0.2
    );
  });
}

/** A second, matched long gun can distinguish a separate liner from a
 * competing trim of its own housing. Confirm both profiles at three
 * depths. The housing axis is never assigned to the liner. */
export function mirroredLiner(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  barrels: readonly IProtrusion[],
  sign: number,
  height: number,
): ICandidate | undefined {
  if (
    candidates.length !== 2 ||
    candidates.some(
      (c) => c.insert !== undefined || c.fittings || c.openings || c.twin,
    )
  )
    return;
  const liner = candidates.find((c) => c.kind === 'shell');
  const jacket = candidates.find((c) => c.kind === 'trim');
  if (!liner || !jacket || liner.support !== jacket.shell) return;
  const main = mesh.shells[liner.shell];
  const plane = sign * jacket.center[1];
  const size = Math.min(liner.width, liner.height);
  const extension = tip(main, sign) - plane - jacket.reach;
  if (
    liner.reach > 0.3 * size ||
    span(main, 1) < 5 * Math.max(liner.width, liner.height) ||
    jacket.reach < 2.5 * Math.max(jacket.width, jacket.height) ||
    -tip(main, -sign) >= plane ||
    extension <= 0 ||
    extension > 0.15 * size ||
    nestedTubes(mesh, liner, sign).length ||
    !barrelAxis(mesh, jacket, sign)
  )
    return;
  const twins = barrels.filter(
    (p) =>
      p.shell !== liner.shell &&
      p.kind === 'shell' &&
      p.insert === undefined &&
      mirrors(liner, p, 0.01 * size),
  );
  if (twins.length !== 1) return;
  const twin = supported(mesh, twins[0], sign, height);
  if (
    twin?.support === undefined ||
    Math.abs(twin.reach - liner.reach) > size * 0.01 ||
    nestedTubes(mesh, twin, sign).length
  )
    return;
  const ids = [liner.shell, jacket.shell, twin.shell, twin.support];
  if (
    new Set(ids).size !== 4 ||
    ids.some((id) =>
      mesh.shells[id].triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  const enabled = new Uint8Array(mesh.shells.length);
  for (const id of ids) enabled[id] = 1;
  for (const fraction of [0.2, 0.5, 0.8]) {
    const pieces = sliceHardware(
      mesh,
      plane + jacket.reach * fraction,
      sign,
      enabled,
    );
    if (
      pieces.length !== 4 ||
      pieces.some((p) => p.crossings < 3 || p.protected)
    )
      return;
    const [inner, outer, other, housing] = ids.map(
      (id) => pieces.find((p) => p.shell === id)?.ring,
    );
    if (
      !inner ||
      !outer ||
      !other ||
      !housing ||
      !surrounds(outer, inner) ||
      !surrounds(housing, other) ||
      !mirrors(inner, other, 0.1 * size) ||
      !mirrors(outer, housing, 0.1 * size)
    )
      return;
  }
  if (
    retainedRail(mesh, liner, jacket.shell, plane, sign) &&
    retainedRail(mesh, twin, twin.support, plane, sign)
  )
    return liner;
}
