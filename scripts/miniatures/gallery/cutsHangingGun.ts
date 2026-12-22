/**
 * A downward gun arm may bend well inboard of its shoulder. Keep the
 * separate barrel, elbow and armor intact when the fitted plane cuts them open.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { supportedShoulder } from './armLinks';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

export function hangingGun(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  array?: { mesh: IStripMesh; carrier: Shell },
): readonly ISectionCut[] {
  const sign = arm.plane.normal[0];
  const shoulder = sign * arm.plane.point[0];
  // A fitted helmet can replace the torso plane with a bounded collar.
  const wall =
    sign *
    (torso.plane.normal[0] === sign
      ? torso.plane.point[0]
      : torso.bounds && torso.clipBounds && torso.plane.normal[2] === -1
        ? sign < 0
          ? torso.bounds.hi[0]
          : torso.bounds.lo[0]
        : 0);
  const elbow = forearm.plane.point[2];
  if (
    Math.abs(sign) !== 1 ||
    arm.bounds ||
    wall <= 0 ||
    shoulder <= wall ||
    [torso, arm, forearm].some((c) => c.group !== G.Upper) ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    !forearm.clipBounds ||
    !forearm.bounds ||
    (sign < 0 ? forearm.bounds.hi : forearm.bounds.lo)[0] !== arm.plane.point[0]
  )
    return cuts;
  const check = createSectionGeometryCheck(body);
  if (
    (!(array && !check(forearm).length) && !openSeamOnly(forearm, check)) ||
    check(torso).length ||
    (check(arm).length && !openSeamOnly(arm, check))
  )
    return cuts;
  const mesh = array?.mesh ?? stripMesh(body, G.Upper);
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const side = mesh.shells.filter((s) => inner(s) > wall);
  const low = side.filter((s) => s.hi[2] < elbow);
  // Start at the lowest outboard casing astride the body midline. Follow
  // triangle contacts, never the unrelated waist or the overlapping wings.
  const roots = low
    .filter((s) => s.lo[1] < 0 && s.hi[1] > 0 && outer(s) > shoulder)
    .sort((a, b) => a.lo[2] - b.lo[2]);
  if (!roots.length || roots[1]?.lo[2] === roots[0].lo[2]) return cuts;
  const gun = [...touchingShells(mesh, low, roots[0])];
  if (gun.length < 2 || (array && !gun.includes(array.carrier))) return cuts;
  const joint = supportedShoulder(
    body,
    mesh,
    new StripSupports(mesh),
    side,
    gun,
  );
  if (
    !joint ||
    joint.parents.length !== 1 ||
    joint.parents[0].hi[2] <= elbow ||
    joint.parents[0].lo[2] >= elbow ||
    !joint.sockets.some((s) => inner(s) < 0)
  )
    return cuts;
  const mode = Mode.REMOVE_SHELLS,
    group = G.Upper;
  const bounds = envelope(joint.limb);
  const x = sign < 0 ? bounds.hi[0] : bounds.lo[0];
  // Removing a deep array can shift the fitted shoulder past one plate.
  // Try the midpoint toward the inner housing, but only if it selects
  // the complete shoulder and leaves every body socket in place.
  const edge = array ? (x + arm.plane.point[0]) / 2 : x;
  const whole: ISectionCut =
    arm.mode === mode && (!array || selectsExactly(body, mesh, arm, joint.limb))
      ? arm
      : {
          section: arm.section,
          mode,
          group,
          bounds,
          plane: { point: [edge, 0, 0], normal: arm.plane.normal },
        };
  const lower: ISectionCut = {
    section: forearm.section,
    mode,
    group,
    bounds: envelope(gun),
    plane: forearm.plane,
  };
  if (
    !selectsExactly(body, mesh, whole, joint.limb) ||
    !selectsExactly(body, mesh, lower, gun) ||
    check(whole).length ||
    check(lower).length
  )
    return cuts;
  const revised = cuts.map((c) =>
    c === arm ? whole : c === forearm ? lower : c,
  );
  return closedCascade(body, revised, torso) ? revised : cuts;
}
