/**
 * Resolve hardware composed of several separate artist shells.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ITrimResult } from '../mounts/trimTypes';
import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { runsInsideShroud } from './barrelAxis';
import { shroudedAxis } from './shroudedAxis';
import { barrelShape, supported } from './stripCandidates';
import {
  attachedOnlyTo,
  shellTree,
  span,
  tapered,
  tip,
} from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];
const center = (s: Shell, i: number) => (s.lo[i] + s.hi[i]) / 2;
const piece = (s: Shell): IProtrusion => ({
  kind: 'shell',
  shell: s.id,
  lo: s.lo,
  hi: s.hi,
});

/** Take the matched insert, braces, narrow rotary tubes and small fittings
 * beyond the sleeve's attachment. One protected face still blocks the edit. */
export function nestedTubes(
  mesh: IStripMesh,
  sleeve: ICandidate,
  sign: number,
): number[] {
  const { lo, hi, center, width, height } = sleeve;
  const size = Math.min(width, height);
  const muzzle = sign > 0 ? hi[1] : -lo[1];
  return mesh.shells
    .filter((s) => {
      if (s.id === sleeve.insert || sleeve.fittings?.includes(s.id))
        return true;
      const base = -tip(s, -sign),
        end = tip(s, sign);
      const diameter = Math.max(span(s, 0), span(s, 2));
      if (
        s.id === sleeve.shell ||
        base <= sign * center[1] ||
        base >= muzzle ||
        diameter >= size * 0.4
      )
        return false;
      const overhang = Math.max(
        lo[0] - s.lo[0],
        s.hi[0] - hi[0],
        lo[2] - s.lo[2],
        s.hi[2] - hi[2],
      );
      const stud = end <= muzzle && end - base < size * 0.4;
      // Simplification can push an attached fastener slightly outside.
      if (overhang > size * 0.02)
        return (
          stud &&
          overhang <= size * 0.1 &&
          attachedOnlyTo(mesh, s, [sleeve.shell])
        );
      const rod =
        Math.abs(end - muzzle) < size * 0.25 && end - base >= diameter * 2;
      return stud || rod;
    })
    .flatMap((s) => s.triangles);
}

/** A narrow arm shroud may be fused to the body while its actual barrel
 * is a separate shell. An ambiguous insert vetoes the entire cut (null).
 * With no such insert, retain the original trim (undefined). */
export function shroudedBarrel(
  mesh: IStripMesh,
  shroud: ICandidate,
  sign: number,
  height: number,
  trim: ITrimResult,
):
  | {
      triangles: readonly number[];
      reach: number;
      bore: ReturnType<typeof shroudedAxis>;
    }
  | null
  | undefined {
  const { width, height: h, reach } = shroud;
  if (reach < Math.max(width, h) * 2.5) return;
  const [x, y, z] = shroud.center;
  const cores = mesh.shells.filter((s) => {
    const beyond = tip(s, sign) - sign * y - reach;
    return (
      s.id !== shroud.shell &&
      beyond > 0 &&
      beyond <= reach * 0.25 &&
      -tip(s, -sign) < sign * y &&
      Math.abs(center(s, 0) - x) <= width * 0.3 &&
      Math.abs(center(s, 2) - z) <= h * 0.3 &&
      barrelShape(piece(s), height)
    );
  });
  if (!cores.length) return;
  const core = cores[0];
  const parent = mesh.shells[shroud.shell];
  const exposure = tip(core, sign) - sign * y;
  if (
    cores.length !== 1 ||
    trim.caps.length !== 1 ||
    trim.caps[0].loops !== 1 ||
    tip(core, -sign) >= tip(parent, -sign) ||
    [0, 2].some(
      (i) => core.lo[i] <= parent.lo[i] || core.hi[i] >= parent.hi[i],
    ) ||
    !tapered(mesh, core, sign) ||
    supported(mesh, piece(core), sign, height)
  )
    return null;
  const jacket = runsInsideShroud(mesh, shroud, core.id, sign, exposure);
  if (!jacket || !attachedOnlyTo(mesh, core, [shroud.shell])) return null;
  // Both sides must physically intersect the core, independent of any
  // triangle that straddles the cut or the new planar cap.
  const tree = shellTree(mesh, core.id);
  const contact = (triangles: readonly number[]) =>
    triangles.length > 0 &&
    crosses(tree, shellTree(mesh, shroud.shell, triangles));
  const behind = parent.triangles.filter((t) =>
    [0, 1, 2].every(
      (i) => sign * (mesh.positions[mesh.indices[3 * t + i] * 3 + 1] - y) < 0,
    ),
  );
  if (!contact(trim.removed) || !contact(behind)) return null;
  return {
    triangles: core.triangles,
    reach: exposure,
    bore: shroudedAxis(mesh, shroud, trim, jacket),
  };
}

/** A wide torso cannon may sit off the centerline with only one small
 * brace in the central search window. Refuse to count that brace alone.
 * Keep ordinary candidates unchanged when there is no competing barrel. */
export function bracedCannon(
  mesh: IStripMesh,
  brace: ICandidate,
  sign: number,
  height: number,
  isolatedHeavyGauss: boolean,
): ICandidate | undefined {
  if (brace.kind !== 'shell' || brace.insert !== undefined) return brace;
  const [x, y, z] = brace.center;
  const nearby = mesh.shells.filter((s) => {
    const w = span(s, 0),
      h = span(s, 2),
      dx = Math.abs(center(s, 0) - x);
    return (
      s.id !== brace.shell &&
      tip(s, sign) - sign * y >=
        Math.max(height * 0.25, brace.reach * 4, w * 3) &&
      Math.abs(center(s, 0)) > Math.abs(x) &&
      dx >= w * 0.25 &&
      dx <= w * 0.5 &&
      Math.abs(center(s, 2) - z) <= h * 0.25 &&
      brace.width <= w * 0.55 &&
      brace.height <= h * 0.65 &&
      barrelShape(piece(s), height)
    );
  });
  if (!nearby.length) return brace;
  if (!isolatedHeavyGauss || nearby.length !== 1 || brace.support === undefined)
    return;
  const main = nearby[0];
  const gun = supported(mesh, piece(main), sign, height);
  if (!gun || gun.support !== brace.support) return;
  const [axis, wall, mid] = gun.center;
  const eps = gun.width * 0.05;
  if (Math.abs(wall - y) > eps) return;
  const opposite = mesh.shells.filter(
    (s) =>
      Math.abs(center(s, 0) - (2 * axis - x)) <= eps &&
      Math.abs(center(s, 2) - z) <= eps &&
      Math.abs(span(s, 1) - (brace.hi[1] - brace.lo[1])) <= eps &&
      Math.abs(span(s, 0) - brace.width) <= eps &&
      Math.abs(span(s, 2) - brace.height) <= eps &&
      Math.abs(tip(s, sign) - (sign * y + brace.reach)) <= eps,
  );
  if (opposite.length !== 1 || !barrelShape(piece(opposite[0]), height)) return;
  const mate = supported(mesh, piece(opposite[0]), sign, height);
  if (
    !mate ||
    mate.support !== brace.support ||
    Math.abs(mate.center[1] - wall) > eps
  )
    return;
  const rails = mesh.shells.filter((s) => {
    const length = tip(s, sign) - sign * wall;
    return (
      Math.abs(center(s, 0) - axis) <= eps &&
      center(s, 2) < mid &&
      s.lo[2] < main.lo[2] &&
      s.hi[2] > main.lo[2] &&
      s.lo[2] >= main.lo[2] - gun.height * 0.25 &&
      length > gun.reach * 0.65 &&
      length < gun.reach * 0.9 &&
      span(s, 0) < gun.width * 0.8 &&
      span(s, 0) > gun.width * 0.4
    );
  });
  if (rails.length !== 1 || !tapered(mesh, rails[0], sign)) return;
  const body = shellTree(mesh, brace.support);
  const barrel = shellTree(mesh, main.id);
  if (!crosses(body, barrel)) return;
  const fittings = [brace.shell, mate.shell, rails[0].id];
  for (const id of fittings) {
    const part = shellTree(mesh, id);
    if (!crosses(barrel, part) || !crosses(body, part)) return;
  }
  return { ...gun, fittings };
}
