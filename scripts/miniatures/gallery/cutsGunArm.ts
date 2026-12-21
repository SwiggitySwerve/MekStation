/**
 * A handless gun arm can tuck under the shoulder. Follow the separated
 * artist elbow and housing instead of leaving their inner walls floating.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retryGunFlank } from './cutsGunFlank';
import { retryGunHousing } from './cutsGunHousing';
import { hangingGun } from './cutsHangingGun';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

export function followGunArm(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
): readonly ISectionCut[] {
  if (forearm.plane.normal[2] === -1)
    return hangingGun(body, cuts, torso, arm, forearm);
  const sign = arm.plane.normal[0];
  const wall = sign * torso.plane.point[0];
  const shoulder = sign * arm.plane.point[0];
  const elbow = forearm.plane.point[1];
  if (
    [torso, arm, forearm].some((c) => c.group !== G.Upper) ||
    arm.bounds ||
    Math.abs(sign) !== 1 ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    torso.plane.normal[0] !== sign ||
    wall <= 0 ||
    shoulder <= wall ||
    forearm.mode !== Mode.CLIP_AND_CAP ||
    !forearm.clipBounds ||
    !forearm.bounds ||
    forearm.plane.normal[1] !== 1 ||
    elbow <= 0
  )
    return cuts;

  const mesh = stripMesh(body, G.Upper);
  const flank = retryGunFlank(body, cuts, mesh, torso, arm, forearm);
  if (flank) return flank;
  if (
    (sign < 0 ? forearm.bounds.hi : forearm.bounds.lo)[0] !== arm.plane.point[0]
  )
    return cuts;
  const repaired = retryGunHousing(body, cuts, mesh, torso, arm, forearm);
  if (repaired) return repaired;
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  // Allow the elbow to wrap around the inside fifth of the shoulder
  // gap. The broad central shoulder plate must still belong to the torso.
  const parts = mesh.shells.filter(
    (s) => inner(s) > shoulder - (shoulder - wall) / 5 && outer(s) > shoulder,
  );
  const links = parts.filter((s) => s.hi[1] <= elbow);
  const gun = parts.filter((s) => s.hi[1] > elbow);
  const housings = gun.filter((s) => s.lo[1] < elbow);
  if (
    links.length !== 1 ||
    housings.length !== 1 ||
    inner(links[0]) >= shoulder ||
    inner(housings[0]) >= shoulder ||
    parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    !supportedHand(mesh, gun, links, body, 0)
  )
    return cuts;
  const contacts = new ShellContacts(mesh);
  const roots = contacts
    .neighbors(links[0].id)
    .map((id) => mesh.shells[id])
    .filter((s) => !gun.includes(s));
  if (
    roots.length !== 1 ||
    inner(roots[0]) <= wall ||
    outer(roots[0]) <= shoulder ||
    !contacts.neighbors(roots[0].id).some((id) => inner(mesh.shells[id]) < 0)
  )
    return cuts;

  const group = G.Upper;
  const mode = Mode.REMOVE_SHELLS;
  const whole: ISectionCut = {
    section: arm.section,
    group,
    mode,
    plane: arm.plane,
    bounds: envelope(parts),
  };
  const point: [number, number, number] = [...forearm.plane.point];
  // The housing wraps back over the joint. Select its center between
  // the end of the upper arm and the original elbow plane.
  point[1] = (links[0].hi[1] + elbow) / 2;
  const lower: ISectionCut = {
    section: forearm.section,
    group,
    mode,
    plane: { point, normal: forearm.plane.normal },
    bounds: envelope(gun),
  };
  const check = createSectionGeometryCheck(body);
  const result = cuts.map((c) =>
    c === arm ? whole : c === forearm ? lower : c,
  );
  return selectsExactly(body, mesh, whole, parts) &&
    selectsExactly(body, mesh, lower, gun) &&
    !check(whole).length &&
    !check(lower).length &&
    closedCascade(body, result, torso)
    ? result
    : cuts;
}
