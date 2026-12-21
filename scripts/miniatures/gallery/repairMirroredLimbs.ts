/**
 * Some mirrored bipeds have two individual hanging arms bolted to one
 * damaged casting. Measure its plates and assign the hip caps to their legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';
import type { IRemoval } from './types';

import { nestedLeg, selectLegShells } from './cutsLegSeams';
import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { repairLegs } from './repairLegs';
import { correctMirror, winding } from './shellWinding';
import { backs } from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { attachedOnlyTo, fragmentTree } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { attached } from './verifyFragments';
import { closedCascade, createSectionGeometryCheck } from './verifySections';
import { fitYokeCuts } from './yokeCuts';
import { correctYokeWinding } from './yokeWinding';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

function shoulder(
  body: Body,
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  root: IRemoval,
  sign: number,
) {
  const left = sign < 0;
  const one = (id: S) => cuts.find((c) => c.section === id);
  const torso = one(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
  const arm = one(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
  const elbow = one(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM);
  const wrist = one(left ? S.LEFT_HAND : S.RIGHT_HAND);
  if (
    !torso ||
    !arm ||
    !elbow ||
    torso.bounds ||
    arm.bounds ||
    [torso, arm].some(
      (c) =>
        c.group !== G.Upper ||
        c.plane.normal[0] !== sign ||
        c.plane.normal[1] ||
        c.plane.normal[2],
    ) ||
    !elbow.bounds ||
    !elbow.clipBounds ||
    elbow.group !== G.Upper ||
    elbow.plane.normal[2] !== -1 ||
    elbow.mode !== Mode.CLIP_AND_CAP ||
    !openSeamOnly(torso, createSectionGeometryCheck(body))
  )
    return;
  const wall = sign * torso.plane.point[0],
    shoulder = sign * arm.plane.point[0];
  const z = elbow.plane.point[2];
  const inner = (s: Shell) => (left ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (left ? -s.lo[0] : s.hi[0]);
  if (wall <= 0 || shoulder <= wall || sign * root.center[0] <= wall) return;
  const arms = mesh.shells.filter(
    (s) => inner(s) > wall && outer(s) > shoulder && s.lo[2] < z && s.hi[2] > z,
  );
  if (arms.length !== 1) return;
  const [limb] = arms;
  const contacts = new ShellContacts(mesh);
  const supports = contacts.neighbors(limb.id).map((id) => mesh.shells[id]);
  const yoke = supports.find((s) => inner(s) < 0 && outer(s) > shoulder);
  const socket = supports.find((s) => inner(s) > wall && s.lo[2] > z);
  if (
    supports.length !== 2 ||
    !yoke ||
    !socket ||
    !attachedOnlyTo(mesh, socket, [yoke.id, limb.id])
  )
    return;
  const guns = mesh.shells.filter((s) => inner(s) > 0 && backs(mesh, s, root));
  const [gun] = guns;
  if (guns.length !== 1 || !attachedOnlyTo(mesh, gun, [yoke.id])) return;
  const parts = [limb, socket, gun];
  if (
    parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    attached(fragmentTree(mesh, parts), G.Lower, body)
  )
    return;
  const whole = { ...arm, mode: Mode.REMOVE_SHELLS };
  const rim = envelope(parts);
  const flank: ISectionCut = {
    ...torso,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [sign * inner(gun), 0, 0], normal: torso.plane.normal },
    bounds: {
      lo: [rim.lo[0], rim.lo[1], Math.min(gun.lo[2], socket.lo[2])],
      hi: rim.hi,
    },
  };
  if (
    !selectsExactly(body, mesh, whole, [limb]) ||
    !selectsExactly(body, mesh, flank, parts)
  )
    return;
  return { limb, socket, yoke, flank, whole, elbow, wrist, sign };
}

/** Place the inner edge in daylight between the elbow and the retained
 * armor. Verify the actual slice so a lower cuff cannot leave a loose chip. */
function fitElbow(
  body: Body,
  mesh: IStripMesh,
  side: NonNullable<ReturnType<typeof shoulder>>,
) {
  const { limb, whole, flank, elbow, wrist, sign } = side;
  const start = elbow.plane.point[2];
  const z = start + (limb.hi[2] - start) / 4;
  let inside = Infinity,
    outside = -Infinity;
  for (let i = 0; i < mesh.indices.length; i++) {
    const v = mesh.indices[i] * 3;
    if (mesh.positions[v + 2] > z) continue;
    const x = sign * mesh.positions[v];
    if (mesh.shellByTriangle[Math.floor(i / 3)] === limb.id)
      inside = Math.min(inside, x);
    else outside = Math.max(outside, x);
  }
  if (!(inside > outside && outside > 0)) return;
  const x = (sign * (inside + outside)) / 2;
  const { lo, hi } = elbow.bounds!;
  const cut: ISectionCut = {
    ...elbow,
    bounds:
      sign < 0 ? { lo, hi: [x, hi[1], hi[2]] } : { lo: [x, lo[1], lo[2]], hi },
    plane: { point: [x, 0, z], normal: elbow.plane.normal },
  };
  const lower = wrist ? [cut, wrist] : [cut];
  const row = [flank, whole, ...lower];
  const check = createSectionGeometryCheck(body);
  if (
    row.some((c) => check(c).length) ||
    (wrist && !retainsStump(body, cut, [wrist])) ||
    !retainsStump(body, whole, lower) ||
    !retainsStump(body, flank, [whole, ...lower]) ||
    row.some((c) => !closedCascade(body, row, c))
  )
    return;
  const result = segmentBodySurfaces(body, [cut.section], [cut]);
  if (
    !result.capTriangles ||
    stripMesh(result.surfaces, G.Upper).shells.length !== mesh.shells.length
  )
    return;
  return cut;
}

/** On a one-piece shank, take the shoe whole when the shank stops above
 * the sole. Otherwise cut only in clear space above the attached plates. */
function fitAnkle(
  body: Body,
  mesh: IStripMesh,
  thigh: ISectionCut,
  shin: ISectionCut,
  foot: ISectionCut,
) {
  const check = createSectionGeometryCheck(body);
  if (
    [thigh, shin, foot].some(
      (c) => !c?.bounds || c.group !== G.Lower || c.plane.normal[2] !== -1,
    ) ||
    thigh.mode !== Mode.REMOVE_SHELLS ||
    shin.mode !== Mode.CLIP_AND_CAP ||
    !foot.clipBounds ||
    check(thigh).length ||
    check(shin).length ||
    !openSeamOnly(foot, check)
  )
    return;
  const { lo, hi } = foot.bounds!;
  const knee = shin.plane.point[2],
    ankle = foot.plane.point[2];
  const limb = mesh.shells.filter(
    (s) => s.lo[2] < knee && s.hi[0] >= lo[0] && s.lo[0] <= hi[0],
  );
  const roots = limb.filter((s) => s.hi[2] > knee);
  const [leg] = roots;
  if (
    roots.length !== 1 ||
    leg.lo[2] >= ankle ||
    ankle >= knee ||
    limb.some(
      (s) =>
        s.lo[0] < lo[0] ||
        s.hi[0] > hi[0] ||
        s.triangles.some((t) => mesh.protectedFaces.has(t)),
    ) ||
    !selectsExactly(body, mesh, thigh, limb) ||
    touchingShells(mesh, limb, leg).size !== limb.length
  )
    return;
  const shoe = limb.filter((s) => s !== leg);
  if (!shoe.length) return;
  const z = ankle + (knee - ankle) / 4;
  const whole = leg.lo[2] > (lo[2] + ankle) / 2;
  if (!whole && shoe.some((s) => s.hi[2] >= z)) return;
  const cut: ISectionCut | undefined = whole
    ? selectLegShells(body, mesh, foot, shoe, foot.bounds!, knee, check)
    : { ...foot, plane: { point: [0, 0, z], normal: foot.plane.normal } };
  if (
    !cut ||
    check(cut).length ||
    !nestedLeg(body, shin, [cut]) ||
    !nestedLeg(body, thigh, [shin, cut])
  )
    return;
  const result = segmentBodySurfaces(body, [cut.section], [cut]);
  if (
    stripMesh(result.surfaces, G.Lower).shells.length !==
    mesh.shells.length - shoe.length
  )
    return;
  return cut;
}

export function repairMirroredLimbs(
  body: Body,
  cuts: readonly ISectionCut[],
  configuration: Config,
  paired: readonly IRemoval[],
): IFragmentRepair | undefined {
  if (
    configuration !== Config.BIPED ||
    paired.length !== 2 ||
    paired.some((r) => r.rear || !r.axis || r.kind !== 'shell') ||
    new Set(cuts.map((c) => c.section)).size !== cuts.length
  )
    return;
  const a = paired.find((r) => r.location === L.LEFT_TORSO),
    b = paired.find((r) => r.location === L.RIGHT_TORSO);
  if (!a || !b) return;
  const upper = stripMesh(body, G.Upper);
  const left = shoulder(body, upper, cuts, a, -1),
    right = shoulder(body, upper, cuts, b, 1);
  if (
    !left ||
    !right ||
    left.yoke !== right.yoke ||
    !winding(upper, left.yoke).open
  )
    return;
  const fix = correctMirror(body, upper, left.limb, right.limb);
  if (!fix) return;
  const { shell, surfaces } = fix;
  const changed = left.limb === shell ? left : right;
  const mate = left.limb === shell ? right : left;
  const before = createSectionGeometryCheck(body);
  if (!openSeamOnly(changed.elbow, before) || before(mate.elbow).length) return;
  const moved = new Map<S, ISectionCut>();
  for (const side of [left, right]) {
    const elbow = fitElbow(surfaces, upper, side);
    if (!elbow) return;
    for (const cut of [side.flank, side.whole, elbow])
      moved.set(cut.section, cut);
  }
  const lower = stripMesh(surfaces, G.Lower);
  for (const chain of legChainsForConfiguration(configuration)) {
    const [thigh, shin, foot] = [chain.thigh, chain.shin, chain.foot].map(
      (id) => cuts.find((c) => c.section === id)!,
    );
    const ankle = fitAnkle(surfaces, lower, thigh, shin, foot);
    if (ankle) moved.set(ankle.section, ankle);
  }
  const revised = cuts.map((c) => moved.get(c.section) ?? c);
  // The wide casting masks small hip caps in the initial bounds clusters.
  // Require no upper contact, then use the existing exact leg-rim proof.
  const waist = groupBounds(surfaces, G.Lower).hi[2];
  const contacts = new ShellContacts(upper);
  const caps = upper.shells
    .filter((s) => s.lo[2] === waist && !contacts.neighbors(s.id).length)
    .map((s) => ({
      group: G.Upper,
      shells: [s.id],
      label: G.Upper + '[' + s.id + ']',
      tree: fragmentTree(upper, [s]),
    }));
  const legs = caps.length
    ? repairLegs(surfaces, revised, configuration, caps)
    : undefined;
  if (caps.length && !legs) return;
  // Hip transfers renumber upper shells. Recover the same casting after
  // those edits and retain the source warning even if its skin is readable.
  const fitted = legs?.surfaces ?? surfaces;
  const yoke = correctYokeWinding(fitted, left.yoke);
  const limbCuts = legs?.cuts ?? revised;
  return {
    surfaces: yoke?.surfaces ?? fitted,
    cuts: limbCuts,
    damageCuts: yoke
      ? fitYokeCuts(yoke.surfaces, limbCuts, yoke.repair.shells[0], [
          left,
          right,
        ])
      : undefined,
    repairs: [
      {
        kind: 'inverted-arm',
        section: changed.whole.section,
        shells: [shell.id],
        triangles: shell.triangles.length,
      },
      ...(legs?.repairs ?? []),
      ...(yoke ? [yoke.repair] : []),
    ],
    warnings: ['source-open-shoulder-yoke'],
  };
}
