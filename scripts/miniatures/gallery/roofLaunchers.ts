/**
 * A wide torso launcher can span the centerline above the cockpit. Its
 * complete carrier must follow the same side as the measured missile face.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { inwardTorsoSlices, openSeamOnly } from './cutsSeams';
import { registerRoofPairs, roofSelection } from './roofPairDamage';
import { backs } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function registerRoofLaunchers(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
): readonly ISectionCut[] {
  const wide = paired.filter(
    (r) =>
      r.kind === 'shell' &&
      !r.rear &&
      r.openings &&
      r.reach &&
      r.face?.wells?.length === r.openings &&
      (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO) &&
      Math.abs(r.center[0]) < r.width / 2,
  );
  if (!wide.length) return registerRoofPairs(body, cuts, paired, configuration);
  if (wide.length !== 1) return cuts;
  const [r] = wide;
  const lip = r.face!;
  if (
    lip.projected ||
    !isPodProfile(lip) ||
    paired.some((p) => p !== r && p.location === r.location && !p.rear)
  )
    return cuts;
  const left = r.location === L.LEFT_TORSO;
  const sign = left ? -1 : 1;
  const section = left ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const sides = cuts.filter((c) => c.section === section);
  const [wall] = sides;
  if (
    sides.length !== 1 ||
    wall.group !== G.Upper ||
    wall.mode !== Mode.CLIP_AND_CAP ||
    wall.plane.normal[0] !== sign
  )
    return cuts;
  const edge = sign * wall.plane.point[0];
  const center = sign * r.center[0];
  const rim = lip.outline.map(([x, z]) => applyFrame(lip.frame, [x, 0, z]));
  const xs = rim.map((p) => sign * p[0]);
  if (
    center <= 0 ||
    center >= edge ||
    Math.min(...xs) >= 0 ||
    Math.max(...xs) <= edge
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper || r.center[2] <= eye.hi[2])
    return cuts;
  const mesh = stripMesh(body, G.Upper);
  const carrier = mesh.shells.find((s) => backs(mesh, s, r));
  if (
    !carrier ||
    carrier.lo[2] <= eye.hi[2] ||
    carrier.triangles.some((t) => mesh.protectedFaces.has(t)) ||
    paired.some((p) => p !== r && inBounds(...p.center, carrier))
  )
    return cuts;
  // The shell has to carry the entire measured lip, clear of the cockpit,
  // opposite flank and both arm cuts. Only the intended wall can cross it.
  const { lo, hi } = carrier;
  if (
    rim.some(([x, , z]) => x < lo[0] || x > hi[0] || z < lo[2] || z > hi[2]) ||
    cuts.some(
      (c) => c !== wall && c.group === G.Upper && reachesCut(carrier, c.plane),
    )
  )
    return cuts;
  // Do not transfer a bridge, helmet or isolated decoration. A single hull
  // shell must physically intersect the carrier, spanning the torso center.
  const neighbors = new ShellContacts(mesh).neighbors(carrier.id);
  if (neighbors.length !== 1) return cuts;
  const hull = mesh.shells[neighbors[0]];
  if (hull.lo[0] >= 0 || hull.hi[0] <= 0 || hull.lo[2] >= eye.lo[2])
    return cuts;
  const roof = roofSelection(body, mesh, section, carrier);
  if (!roof) return cuts;
  const check = createSectionGeometryCheck(body);
  const candidates = openSeamOnly(wall, check)
    ? inwardTorsoSlices(wall, cuts, groupBounds(body, G.Upper))
    : [wall];
  for (const side of candidates) {
    if (check(side).length) continue;
    const result = [...cuts.map((c) => (c === wall ? side : c)), roof];
    if (closedCascade(body, result, side, configuration)) return result;
  }
  return cuts;
}
