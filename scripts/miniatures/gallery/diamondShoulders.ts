/**
 * A raised shoulder cassette may overlap a whole arm in projection.
 * Select complete articulated shells below the cassette without letting
 * a launcher or its support leave with the arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { armNeighbors } from './armLinks';
import { independentLegs } from './cutsGunHousing';
import { retainsStump } from './cutsNested';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { holdRoofBar } from './roofBar';
import { stripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function registerDiamondShoulders(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] | undefined {
  const diamonds = paired.filter((r) => r.sleeveWells === 4).length === 8;
  const stacked =
    [L.LEFT_ARM, L.RIGHT_ARM].every(
      (arm) =>
        paired.filter((r) => r.location === arm && r.stackedLens && r.axis)
          .length === 2,
    ) && paired.filter((r) => r.face?.wells?.length === 4).length === 5;
  if (!diamonds && !stacked) return;
  const rack = diamonds
    ? paired.find(
        (r) => r.location === L.LEFT_TORSO && r.face?.wells?.length === 6,
      )
    : undefined;
  if (diamonds && (!rack || rack.rear)) return;
  const mesh = stripMesh(body, G.Upper),
    links = new StripSupports(mesh),
    check = createSectionGeometryCheck(body);
  const result = cuts.slice();
  const roof = holdRoofBar(body, mesh, result, paired);
  const { lo, hi } = groupBounds(body, G.Upper),
    bottom = rack ? rack.center[2] - rack.height / 2 : roof;
  if (bottom === undefined) return;
  for (const [sign, torso, arm, forearm, hand] of [
    [-1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND],
    [1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
  ] as const) {
    const side = result.find((c) => c.section === torso),
      i = cuts.findIndex((c) => c.section === arm),
      old = cuts[i];
    if (
      !old ||
      !side ||
      old.group !== G.Upper ||
      side.plane.normal[0] !== sign ||
      old.plane.normal[0] !== sign
    )
      return;
    const handIndex = cuts.findIndex((c) => c.section === hand);
    const forearmIndex = cuts.findIndex((c) => c.section === forearm);
    if (handIndex < 0 || forearmIndex < 0) return;
    const distal = [cuts[handIndex], cuts[forearmIndex]];
    const edge = (sign * (old.plane.point[0] + side.plane.point[0])) / 2;
    const inner = (s: (typeof mesh.shells)[number]) =>
      sign * (sign < 0 ? s.hi[0] : s.lo[0]);
    const limb = mesh.shells.filter((s) => inner(s) > edge);
    const sockets = armNeighbors(mesh, links, limb);
    const roots = armNeighbors(mesh, links, sockets).filter((s) =>
      limb.includes(s),
    );
    if (
      sockets.length !== 1 ||
      roots.length !== 1 ||
      limb.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
      !independentLegs(body, mesh, limb) ||
      !links.accept(limb.flatMap((s) => s.triangles))
    )
      return;
    const joined = touchingShells(mesh, limb, roots[0]);
    if (
      limb.some(
        (s) =>
          !joined.has(s) &&
          (links.neighbors(s.id).length ||
            ![...joined].some((g) => links.embedded(s.id, g.id))),
      )
    )
      return;
    const upper: ISectionCut = {
      section: arm,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: {
        point: [sign * Math.min(...limb.map(inner)), 0, 0],
        normal: old.plane.normal,
      },
      bounds: { lo, hi: [hi[0], hi[1], bottom] },
    };
    // A forward-facing palm can reach inside both old side walls. Trace
    // from the furthest knuckle back to its single wrist connection.
    const [root] = roots;
    const reach = limb.filter((s) => s !== root);
    const wrists = armNeighbors(mesh, links, roots).filter((s) =>
      reach.includes(s),
    );
    if (
      wrists.length !== 1 ||
      reach.length < 3 ||
      root.hi[1] <= 0 ||
      distal.some((c) => c.plane.normal[1] !== 1)
    )
      return;
    const branches = reach.filter((s) => s !== wrists[0]);
    const end = branches.reduce((a, b) => (a.hi[1] > b.hi[1] ? a : b));
    const fist = [...touchingShells(mesh, branches, end)];
    const parents = armNeighbors(mesh, links, fist);
    if (
      fist.length < 2 ||
      parents.length !== 1 ||
      parents[0] !== wrists[0] ||
      fist.some((p) => p.lo[1] <= root.hi[1])
    )
      return;
    const forward = (
      section: S,
      parts: typeof limb,
      y: number,
    ): ISectionCut => ({
      section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      bounds: envelope(parts),
      plane: { point: [0, y, 0], normal: [0, 1, 0] },
    });
    // The fingers fold over the forearm's inboard optic. Use the front
    // of the supporting wrist as the seat boundary, then prove that the
    // complete fist still leaves without removing any forearm shell.
    const gauntlet = forward(hand, fist, wrists[0].hi[1]);
    const lower = forward(forearm, reach, root.hi[1] * 0.75);
    result[i] = upper;
    result[handIndex] = gauntlet;
    result[forearmIndex] = lower;
    if (
      !selectsExactly(body, mesh, upper, limb) ||
      !selectsExactly(body, mesh, lower, reach) ||
      !selectsExactly(body, mesh, gauntlet, fist) ||
      [upper, lower, gauntlet].some((c) => check(c).length) ||
      !retainsStump(body, upper, [lower, gauntlet]) ||
      !retainsStump(body, lower, [gauntlet]) ||
      !closedCascade(body, result, upper) ||
      !closedCascade(body, result, side)
    )
      return;
  }
  return result;
}
