/**
 * Follow a multi-piece artist arm that reaches inward across its shoulder.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  ISectionCut,
  ISectionCutPlane,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { retryArmCorner } from './cutsArmCorner';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import { stripMesh } from './stripMesh';
import { fragmentTree } from './verifyFragments';
import { closedCascade } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** Every part must contact its parent, directly or through another part
 * of this joint. Boundaries alone cannot distinguish a finger from a pod. */
function joined(mesh: IStripMesh, parts: Shell[], parent: Shell[]) {
  const trees = parts.map((s) => fragmentTree(mesh, [s]));
  const root = fragmentTree(mesh, parent);
  const reached = new Set([root]);
  for (const from of reached)
    for (const to of trees)
      if (!reached.has(to) && crosses(from, to)) reached.add(to);
  return reached.size === parts.length + 1;
}

/** The line from the shoulder at y=0 to the inner knuckle at the wrist. */
export function angledPlane(
  arm: ISectionCut,
  inner: number,
  wrist: number,
): ISectionCutPlane {
  const { point, normal } = arm.plane;
  const sign = normal[0];
  const slope = (sign * point[0] - inner) / wrist;
  const length = Math.hypot(1, slope);
  return { point, normal: [sign / length, slope / length, 0] };
}

/** The forearm can reach behind the elbow. Find the one shoulder that
 * touches the hull, then follow its rear plates without crossing the elbow. */
function guardedReach(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  limb: Shell[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut[] | undefined {
  const mode = SectionCutMode.REMOVE_SHELLS;
  const group = G.Upper;
  const sign = arm.plane.normal[0];
  const shoulder = sign * arm.plane.point[0];
  const elbow = forearm.plane.point[1];
  const wrist = hand.plane.point[1];
  const fist = limb.filter((s) => s.lo[1] > elbow);
  const inner = Math.min(...fist.map((s) => (sign < 0 ? -s.hi[0] : s.lo[0])));
  const wall = sign * torso.plane.point[0];
  const rest = mesh.shells.filter((s) => !limb.includes(s));
  if (
    arm.mode !== mode ||
    arm.bounds ||
    !rest.length ||
    check(torso).length ||
    inner >= shoulder ||
    inner < (shoulder + wall) / 2 ||
    !fist.some((s) => s.hi[1] > wrist) ||
    limb.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const hull = fragmentTree(mesh, rest);
  const behind = limb.filter((s) => s.hi[1] <= elbow);
  const trees = new Map(behind.map((s) => [s, fragmentTree(mesh, [s])]));
  const upper = new Set(behind.filter((s) => crosses(trees.get(s)!, hull)));
  if (upper.size !== 1) return;
  for (const s of upper)
    for (const t of behind)
      if (!upper.has(t) && crosses(trees.get(s)!, trees.get(t)!)) upper.add(t);
  const reach = limb.filter((s) => !upper.has(s));
  const links = reach.filter((s) => !fist.includes(s));
  if (
    !links.some((s) => s.lo[1] <= elbow && s.hi[1] > elbow) ||
    crosses(fragmentTree(mesh, reach), hull) ||
    !supportedHand(mesh, fist, links, body, 0)
  )
    return;
  const bounds = envelope(reach);
  const whole: ISectionCut = {
    section: arm.section,
    group,
    mode,
    plane: {
      point: [(sign * (inner + shoulder)) / 2, 0, 0],
      normal: arm.plane.normal,
    },
  };
  const lower: ISectionCut = {
    section: forearm.section,
    group,
    mode,
    bounds,
    plane: angledPlane(arm, inner, wrist),
  };
  const distal: ISectionCut = {
    section: hand.section,
    group,
    mode,
    bounds,
    plane: {
      point: [arm.plane.point[0], Math.min(...fist.map((s) => s.lo[1])), 0],
      normal: hand.plane.normal,
    },
  };
  const result = [whole, lower, distal];
  if (
    result.some(
      (c, i) =>
        !selectsExactly(body, mesh, c, [limb, reach, fist][i]) ||
        check(c).length,
    ) ||
    !closedCascade(body, [torso, ...result], torso)
  )
    return;
  return result;
}

export function retryReach(
  surfaces: readonly IMiniatureSurface[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut[] | undefined {
  const corner = retryArmCorner(surfaces, torso, arm, forearm, hand, check);
  if (corner) return corner;
  const sign = arm.plane.normal[0];
  const elbow = forearm.plane.point[1],
    wrist = hand.plane.point[1];
  if (
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    [torso, arm, forearm, hand].some((c) => c.group !== G.Upper) ||
    [forearm, hand].some((c) => !c.clipBounds || c.plane.normal[1] !== 1) ||
    elbow <= 0 ||
    wrist <= elbow ||
    !openSeamOnly(forearm, check) ||
    [arm, hand].some((c) => check(c).length && !openSeamOnly(c, check))
  )
    return;
  const mesh = stripMesh(surfaces, G.Upper);
  const wall = sign * torso.plane.point[0],
    shoulder = sign * arm.plane.point[0];
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const side = mesh.shells.filter((s) => inner(s) > wall);
  const fist = side.filter((s) => s.lo[1] > elbow && s.hi[1] > wrist);
  const links = side.filter(
    (s) =>
      s.lo[1] <= elbow &&
      s.hi[1] > elbow &&
      s.hi[1] <= wrist &&
      outer(s) > shoulder,
  );
  const upper = side.filter(
    (s) => s.hi[1] <= elbow && (inner(s) + outer(s)) / 2 > shoulder,
  );
  if (upper.length > 1)
    return guardedReach(
      surfaces,
      mesh,
      side.filter((s) => outer(s) > shoulder),
      torso,
      arm,
      forearm,
      hand,
      check,
    );
  if (
    upper.length !== 1 ||
    !links.length ||
    !fist.some((s) => inner(s) < shoulder && outer(s) > shoulder) ||
    !joined(mesh, links, upper) ||
    !joined(mesh, fist, links)
  )
    return;
  const reach = [...links, ...fist];
  const limb = [...upper, ...reach];
  const rest = mesh.shells.filter((s) => !limb.includes(s));
  if (
    !rest.length ||
    crosses(fragmentTree(mesh, reach), fragmentTree(mesh, rest))
  )
    return;

  const bounds = envelope(reach);
  const mode = SectionCutMode.REMOVE_SHELLS;
  const group = G.Upper;
  const whole: ISectionCut = {
    section: arm.section,
    group,
    mode,
    plane: angledPlane(arm, Math.min(...fist.map(inner)), wrist),
  };
  // The forearm center is between shoulder and elbow. These planes
  // select complete pieces only. Confirmation below covers every shell.
  const lower: ISectionCut = {
    section: forearm.section,
    group,
    mode,
    bounds,
    plane: { point: [arm.plane.point[0], elbow / 2, 0], normal: [0, 1, 0] },
  };
  const distal: ISectionCut = {
    section: hand.section,
    group,
    mode,
    bounds,
    plane: hand.plane,
  };
  const proposed = [whole, lower, distal];
  if (
    proposed.some(
      (c, i) =>
        !selectsExactly(surfaces, mesh, c, [limb, reach, fist][i]) ||
        check(c).length,
    )
  )
    return;
  return proposed;
}
