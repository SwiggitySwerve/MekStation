/**
 * A hollow shoulder and its forward gun are built from open-backed
 * castings. Keep separate castings intact. Check the runtime selection,
 * remaining supports and both joint chains before replacing a single cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  legChainsForConfiguration,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { armNeighbors } from './armLinks';
import { fusedSleeveCut } from './cutsFusedSleeve';
import { independentLegs } from './cutsGunHousing';
import { nestedLeg, selectLegShells } from './cutsLegSeams';
import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { backs } from './stripCandidates';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Shell = IStripMesh['shells'][number];

const safe = (mesh: IStripMesh, parts: readonly Shell[]) =>
  parts.length > 0 &&
  parts.every((s) => s.triangles.every((f) => !mesh.protectedFaces.has(f))) &&
  new StripSupports(mesh).accept(parts.flatMap((s) => s.triangles));

/** The shoe pivots against the bottom of the calf. Several knee plates
 * overlap the calf but belong to the thigh. Allow only the small overlap
 * at the joint and prove the original selector takes exactly those pieces. */
function lowerJoints(body: Body, cuts: Cuts) {
  const mesh = stripMesh(body, G.Lower),
    contacts = new StripSupports(mesh);
  const check = createSectionGeometryCheck(body);
  const result = cuts.slice();
  for (const chain of legChainsForConfiguration(C.BIPED)) {
    const [hip, knee, ankle] = [chain.thigh, chain.shin, chain.foot].map((id) =>
      cuts.find((c) => c.section === id),
    );
    if (
      !hip ||
      !knee?.bounds ||
      !ankle?.bounds ||
      hip.mode !== Mode.REMOVE_SHELLS ||
      [hip, knee, ankle].some(
        (c) => c.group !== G.Lower || c.plane.normal[2] !== -1,
      ) ||
      !openSeamOnly(knee, check) ||
      !openSeamOnly(ankle, check)
    )
      return;
    const [h, k, a] = [hip, knee, ankle].map((c) => c.plane.point[2]);
    if (h <= k || k <= a) return;
    const own = (s: Shell) =>
      chain.location === L.LEFT_LEG ? s.hi[0] < 0 : s.lo[0] > 0;
    const calf = mesh.shells.filter((s) => own(s) && s.hi[2] < k + (h - k) / 8);
    const shoe = calf.filter((s) => s.hi[2] < a + (k - a) / 8);
    const pins = armNeighbors(mesh, contacts, calf);
    const hinges = armNeighbors(mesh, contacts, shoe);
    if (
      !safe(mesh, shoe) ||
      !safe(mesh, calf) ||
      !pins.length ||
      pins.some((s) => !own(s) || s.lo[2] >= k || s.hi[2] >= h) ||
      !hinges.length ||
      hinges.some((s) => !calf.includes(s)) ||
      shoe.filter((s) =>
        contacts.neighbors(s.id).some((i) => hinges.includes(mesh.shells[i])),
      ).length !== 1
    )
      return;
    const shin = selectLegShells(body, mesh, knee, calf, knee.bounds, h, check);
    const foot = selectLegShells(
      body,
      mesh,
      ankle,
      shoe,
      ankle.bounds,
      k,
      check,
    );
    if (
      !shin ||
      !foot ||
      !nestedLeg(body, shin, [foot]) ||
      !nestedLeg(body, hip, [shin, foot])
    )
      return;
    result[result.indexOf(knee)] = shin;
    result[result.indexOf(ankle)] = foot;
  }
  return result;
}

/** The spherical joint projects inward past the arm. Select its central
 * quarter separately to avoid taking either the facing or the back plate.
 * The selector must remove that one casting and nothing else. */
function pivot(ball: Shell, arm: ISectionCut, wall: number): ISectionCut {
  const corner = (factor: number): [number, number, number] =>
    [0, 1, 2].map((i) => ball.lo[i] + (ball.hi[i] - ball.lo[i]) * factor) as [
      number,
      number,
      number,
    ];
  return {
    ...arm,
    plane: { point: [wall, 0, 0], normal: arm.plane.normal },
    bounds: { lo: corner(3 / 8), hi: corner(5 / 8) },
  };
}

export function maskedRackCuts(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
): Cuts | undefined {
  const racks = paired.filter(
    (r) =>
      !r.rear &&
      r.kind === 'wells' &&
      r.capTriangles > 0 &&
      r.face?.wells?.length === r.openings &&
      (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO),
  );
  const chest = racks.find((r) => r.openings === 4),
    high = racks.find((r) => r.openings === 15);
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    racks.length !== 2 ||
    !chest ||
    !high ||
    chest.location !== high.location ||
    high.center[2] - high.height / 2 <= chest.center[2] + chest.height / 2 ||
    !head?.bounds ||
    head.group !== G.Upper ||
    head.mode !== Mode.REMOVE_SHELLS ||
    cuts.some((c) => c.section === S.LEFT_HAND || c.section === S.RIGHT_HAND)
  )
    return;
  const { upper, lower, height } = galleryBounds(body),
    unit = height / 100;
  const mesh = stripMesh(body, G.Upper),
    contacts = new StripSupports(mesh);
  const core = Math.max(-head.bounds.lo[0], head.bounds.hi[0]);
  const middle = (chest.center[2] + high.center[2]) / 2;
  const check = createSectionGeometryCheck(body);
  const result = cuts.slice();
  for (const [side, armId, distal, sign, location] of [
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, -1, L.LEFT_TORSO],
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, 1, L.RIGHT_TORSO],
  ] as const) {
    const [torso, arm, forearm] = [side, armId, distal].map((id) =>
      cuts.find((c) => c.section === id),
    );
    if (
      !torso ||
      !arm ||
      !forearm ||
      torso.bounds ||
      arm.bounds ||
      !forearm.clipBounds ||
      torso.plane.normal[0] !== sign ||
      arm.plane.normal[0] !== sign ||
      forearm.plane.normal[1] !== 1 ||
      !openSeamOnly(torso, check) ||
      [torso, arm, forearm].some(
        (c) =>
          c.group !== G.Upper ||
          cuts.filter((t) => t.section === c.section).length !== 1,
      )
    )
      return;
    const shoulder = sign * arm.plane.point[0],
      reach = forearm.plane.point[1];
    const wall = core + 3 * unit;
    const edge = shoulder - (shoulder - sign * torso.plane.point[0]) / 12;
    if (!(edge > wall && reach > 0)) return;
    const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
    const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
    const waist = lower.hi[2] + unit;
    // Exclude the waist trim and all center-spanning armor. An elbow
    // can hang below the waist but must reach past the shoulder.
    const parts = mesh.shells.filter(
      (s) => inner(s) > core + unit && (s.hi[2] > waist || outer(s) > shoulder),
    );
    const limb = parts.filter((s) => s.hi[2] < middle && outer(s) > shoulder);
    const distalParts = limb.filter(
      (s) => s.lo[1] > -unit / 5 && s.hi[1] > reach / 2,
    );
    const flank = parts.filter((s) => !limb.includes(s));
    const links = armNeighbors(mesh, contacts, limb);
    const bearings = links.filter(
      (s) =>
        s.hi[2] < high.center[2] &&
        s.lo[2] > chest.center[2] - chest.height / 2 &&
        outer(s) > shoulder,
    );
    const [ball] = bearings;
    if (
      bearings.length !== 1 ||
      !links.every((s) => flank.includes(s)) ||
      !safe(mesh, parts) ||
      !safe(mesh, distalParts) ||
      !safe(mesh, [...limb, ball]) ||
      !independentLegs(body, mesh, limb)
    )
      return;
    const joint = armNeighbors(mesh, contacts, [...limb, ball]);
    const elbow = armNeighbors(mesh, contacts, distalParts);
    if (
      joint.length !== 1 ||
      !flank.includes(joint[0]) ||
      !elbow.length ||
      !elbow.every((s) => limb.includes(s))
    )
      return;
    if (
      location === chest.location &&
      !racks.every((r) => flank.some((s) => backs(mesh, s, r)))
    )
      return;
    const shell = (
      section: S,
      point: ISectionCut['plane']['point'],
      parts: Shell[],
      normal = arm.plane.normal,
    ): ISectionCut => ({
      group: G.Upper,
      section,
      mode: Mode.REMOVE_SHELLS,
      plane: { point, normal },
      bounds: envelope(parts),
    });
    const group: ISectionCut = {
      ...shell(side, [sign * wall, 0, 0], flank),
      bounds: {
        lo: [sign < 0 ? -edge : 0, upper.lo[1], waist],
        hi: [sign < 0 ? 0 : edge, upper.hi[1], upper.hi[2]],
      },
    };
    const upperArm = shell(armId, [sign * edge, 0, 0], limb);
    const socket = pivot(ball, upperArm, sign * wall);
    const wrist = shell(
      distal,
      [0, reach / 2, 0],
      distalParts,
      forearm.plane.normal,
    );
    for (const [trial, expected] of [
      [group, flank],
      [upperArm, limb],
      [socket, [ball]],
      [wrist, distalParts],
    ] as const)
      if (!selectsExactly(body, mesh, trial, expected) || check(trial).length)
        return;
    if (!retainsStump(body, upperArm, [wrist])) return;
    const sleeve = fusedSleeveCut(
      mesh,
      wrist,
      limb,
      distalParts,
      elbow,
      paired.filter(
        (r) => r.location === (sign < 0 ? L.LEFT_ARM : L.RIGHT_ARM),
      ),
      unit / 5,
    );
    result[result.indexOf(torso)] = group;
    result[result.indexOf(arm)] = upperArm;
    result[result.indexOf(forearm)] =
      sleeve && !check(sleeve).length && retainsStump(body, upperArm, [sleeve])
        ? sleeve
        : wrist;
    result.push(socket);
    if (
      !closedCascade(body, result, upperArm, C.BIPED) ||
      !closedCascade(body, result, group, C.BIPED)
    )
      return;
  }
  return lowerJoints(body, result);
}
