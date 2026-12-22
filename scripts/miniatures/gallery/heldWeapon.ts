/**
 * A long handheld blade can make the nominal arm consist only of its tip.
 * Recover the arm from physical contacts without stripping the artist's weapon.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  ISectionCut,
  ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';
import type { IFragment } from './verifyFragments';

import { armNeighbors, supportedShoulder } from './armLinks';
import { angledPlane } from './cutsReach';
import { selectsExactly } from './cutsShell';
import { moveShells, sameSelection } from './moveShells';
import { envelope, supportedHand, touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** Every exposed vertex must stay in a slender band along the grip-to-tip
 * line. The entire handle and blade must also fall on the hand side of the
 * wrist plane, so a view from another angle cannot offer them as arm seats. */
function bladeFits(
  mesh: IStripMesh,
  blade: Shell,
  grip: ISectionCutBounds,
  wrist: ISectionCut,
  sign: number,
  reach: number,
) {
  const { positions: p, indices } = mesh;
  const { normal, point } = wrist.plane;
  const vertices = new Set<number>();
  let tip = 0;
  for (const t of blade.triangles)
    for (let i = 0; i < 3; i++) {
      const v = indices[3 * t + i] * 3;
      if (!vertices.size || sign * p[v] > sign * p[tip]) tip = v;
      vertices.add(v);
    }
  const center = grip.lo.map((v, i) => (v + grip.hi[i]) / 2);
  const radius = Math.min(grip.hi[1] - grip.lo[1], grip.hi[2] - grip.lo[2]) / 2;
  for (const v of vertices) {
    if ((p[v] - point[0]) * normal[0] + (p[v + 1] - point[1]) * normal[1] <= 0)
      return false;
    if (sign * p[v] <= reach) continue;
    const t = (p[v] - center[0]) / (p[tip] - center[0]);
    const offset = (k: number) =>
      p[v + k] - center[k] - t * (p[tip + k] - center[k]);
    if (Math.hypot(offset(1), offset(2)) > radius) return false;
  }
  return true;
}

export function repairHeldWeapon(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: C,
  fragments: readonly IFragment[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
): IFragmentRepair | undefined {
  const sign = arm.plane.normal[0];
  const split = sign * arm.plane.point[0];
  const wall = sign * torso.plane.point[0];
  if (
    configuration !== C.BIPED ||
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    arm.bounds ||
    torso.bounds ||
    wall <= 0 ||
    wall >= split ||
    [torso, arm, forearm, hand].some((c) => c.mode !== Mode.CLIP_AND_CAP) ||
    [forearm, hand].some(
      (c) => !c.clipBounds || !c.bounds || c.plane.normal[2] !== -1,
    ) ||
    fragments.some(
      ({ tree: { box } }) =>
        box.min.y <= 0 || (sign < 0 ? -box.min.x : box.max.x) >= wall,
    )
  )
    return;
  const shells = fragments.flatMap((f) => f.shells);
  const transfer = moveShells(body, G.Lower, shells, 'waist-rim');
  if (!transfer) return;
  const { surfaces, original, moved, triangles } = transfer;
  const mesh = stripMesh(surfaces, G.Upper);
  const inner = (s: ISectionCutBounds) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: ISectionCutBounds) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const outboard = mesh.shells.filter((s) => outer(s) > split);
  if (outboard.length !== 1) return;
  const [blade] = outboard;
  const rest = mesh.shells.filter((s) => s !== blade);
  const reach = Math.max(...rest.map(outer));
  if (inner(blade) <= 0 || blade.lo[1] <= 0 || outer(blade) <= 2 * reach)
    return;
  const contacts = new StripSupports(mesh);
  const fingers = armNeighbors(mesh, contacts, [blade]);
  if (fingers.length < 2) return;
  const grip = envelope(fingers);
  const inside = inner(grip),
    wrist = grip.lo[1];
  if (inside <= inner(blade) || inside >= reach || wrist <= blade.lo[1]) return;

  // Trace the connected palm from the blade, then follow the only cuff
  // behind it. All transferred fingertips must belong to the same grip.
  const edge = (inner(blade) + inside) / 2;
  const side = [blade, ...rest.filter((s) => inner(s) > edge)];
  const fist = [
    ...touchingShells(
      mesh,
      side.filter((s) => s === blade || s.lo[1] > blade.lo[1]),
      blade,
    ),
  ];
  const links = armNeighbors(mesh, contacts, fist);
  if (
    links.length !== 1 ||
    !supportedHand(mesh, fist, links, surfaces, triangles)
  )
    return;
  const lower = [...fist, ...links];
  const joint = supportedShoulder(surfaces, mesh, contacts, side, lower);
  if (!joint || joint.limb.length !== side.length) return;
  const flank = joint.sockets.filter(
    (s) => inner(s) > 0 && !s.triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  if (!flank.length) return;
  const whole = [...side, ...flank];
  const shoulder = (sign * (inside + outer(grip))) / 2;
  const elbow = Math.max(...joint.parents.map((s) => s.hi[1]));
  if (elbow >= wrist) return;

  const pick = (
    source: ISectionCut,
    parts: Shell[],
    plane: ISectionCut['plane'],
  ) => ({
    source,
    parts,
    cut: {
      section: source.section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      bounds: envelope(parts),
      plane,
    } satisfies ISectionCut,
  });
  const slope = (wrist - blade.lo[1]) / (reach - inside);
  const length = Math.hypot(1, slope);
  const distal = pick(hand, fist, {
    point: [sign * inside, wrist, 0],
    normal: [(sign * slope) / length, 1 / length, 0],
  });
  if (!bladeFits(mesh, blade, grip, distal.cut, sign, reach)) return;
  const proposed = [
    distal,
    pick(forearm, lower, { point: [0, elbow, 0], normal: [0, 1, 0] }),
    pick(
      arm,
      side,
      angledPlane(
        {
          ...arm,
          plane: { point: [shoulder, 0, 0], normal: arm.plane.normal },
        },
        inside,
        wrist,
      ),
    ),
    pick(torso, whole, {
      point: [sign * inside, 0, 0],
      normal: torso.plane.normal,
    }),
  ];
  const replacements = new Map<ISectionCut, ISectionCut>();
  const check = createSectionGeometryCheck(surfaces);
  for (const { source, cut, parts } of proposed) {
    if (
      check(cut).length ||
      !selectsExactly(surfaces, mesh, cut, parts) ||
      !sameSelection(body, surfaces, moved, cut, true)
    )
      return;
    replacements.set(source, cut);
  }
  // No opposite limb or leg may acquire a transferred finger through a weld.
  for (const cut of cuts) {
    if (replacements.has(cut)) continue;
    if (cut.group === G.Upper && cut.mode === Mode.REMOVE_SHELLS) {
      if (!sameSelection(body, surfaces, moved, cut, false)) return;
    } else if (
      segmentBodySurfaces(
        cut.group === G.Lower ? original : moved,
        [cut.section],
        [cut],
      ).removedTriangles
    )
      return;
  }
  return {
    surfaces,
    cuts: cuts.map((c) => replacements.get(c) ?? c),
    repairs: [{ section: hand.section, shells, triangles }],
  };
}
