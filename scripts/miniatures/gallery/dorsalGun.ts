/**
 * A gun on a wide backpack can project beyond the nominal arm boundary.
 * Prove the actual support chain before changing which section owns it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IStripResult } from './types';

import { pairedBarrel } from './barrels';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { touchingShells, envelope } from './repairArm';
import { backs, frontFace, removalShortfall } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Plan = ReturnType<typeof galleryCutPlan>;

/** There must be two independent contact chains on this side. The gun
 * connects only to a central pack behind the bearing. The arm connects
 * to a different central casting and ends below the visor. */
function inspect(
  { surfaces, removals }: IStripResult,
  geometry: IGalleryGeometry,
  right: boolean,
): Plan | undefined {
  const [root] = removals;
  const sign = right ? 1 : -1;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  const [x, y, z] = root.center;
  if (
    !eye.has ||
    headGroup !== G.Upper ||
    y >= 0 ||
    z - root.height / 2 <= eye.hi[2]
  )
    return;
  const mesh = stripMesh(surfaces, G.Upper);
  const side = mesh.shells.filter((s) => (right ? s.lo[0] > 0 : s.hi[0] < 0));
  const mount = side.find((s) => backs(mesh, s, root));
  if (
    !mount ||
    mount.lo[2] <= eye.hi[2] ||
    side.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const dorsal = touchingShells(mesh, side, mount);
  const limb = side.filter((s) => !dorsal.has(s));
  if (
    dorsal.size < 2 ||
    limb.length < 2 ||
    [...dorsal].some((s) => s.hi[1] >= 0) ||
    limb.some((s) => s.hi[2] >= eye.lo[2]) ||
    touchingShells(mesh, limb, limb[0]).size !== limb.length
  )
    return;
  const contacts = new ShellContacts(mesh);
  const center = (parts: typeof side) => {
    const adjacent = new Set(
      parts
        .flatMap((s) => contacts.neighbors(s.id))
        .map((id) => mesh.shells[id])
        .filter((s) => !side.includes(s)),
    );
    const [part] = adjacent;
    if (
      adjacent.size === 1 &&
      part.lo[0] < 0 &&
      part.hi[0] > 0 &&
      !part.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return part;
  };
  const pack = center([...dorsal]),
    trunk = center(limb);
  if (
    !pack ||
    !trunk ||
    pack.hi[1] >= 0 ||
    trunk.hi[1] <= 0 ||
    !contacts.neighbors(pack.id).includes(trunk.id)
  )
    return;

  const { seed, refined } = galleryCutPlan(surfaces, geometry);
  const arm = refined.find(
    (c) => c.section === (right ? S.RIGHT_UPPER_ARM : S.LEFT_UPPER_ARM),
  );
  const torso = refined.find(
    (c) => c.section === (right ? S.RIGHT_TORSO : S.LEFT_TORSO),
  );
  if (
    !arm ||
    arm.group !== G.Upper ||
    arm.mode !== Mode.REMOVE_SHELLS ||
    arm.bounds ||
    !torso ||
    torso.group !== G.Upper ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    arm.plane.normal[0] !== sign ||
    torso.plane.normal[0] !== sign ||
    sign * (x - torso.plane.point[0]) <= root.width / 2
  )
    return;
  const parts = limb.filter(
    (s) => sign * ((right ? s.hi : s.lo)[0] - arm.plane.point[0]) > 0,
  );
  if (!parts.length || parts.length === limb.length) return;
  const bounded = { ...arm, bounds: envelope(parts) };
  const adjusted = refined.map((c) => (c === arm ? bounded : c));
  const check = createSectionGeometryCheck(surfaces);
  if (
    !selectsExactly(surfaces, mesh, bounded, parts) ||
    check(bounded).length ||
    ![bounded, torso].every((c) =>
      closedCascade(surfaces, adjusted, c, geometry.configuration),
    )
  )
    return;
  const depth = (cuts: Plan['refined'], section: S) => {
    const removed = sectionSubtree(section, geometry.configuration);
    const remaining = segmentBodySurfaces(surfaces, removed, cuts);
    return frontFace(stripMesh(remaining.surfaces, G.Upper), undefined, x, z, 1)
      .depth;
  };
  // Require a demonstrated conflict. The new cut must preserve the exact
  // contact after arm loss and clear the full sight line after torso loss.
  if (
    depth(refined, arm.section) >= y - root.width * 0.1 ||
    Math.abs(depth(adjusted, arm.section) - y) > 1e-4 ||
    depth(adjusted, torso.section) !== -Infinity
  )
    return;
  return { seed, refined: adjusted };
}

/** Correct ownership only. Never increase the number of removals, alter
 * mesh data, or treat the unmatched arm laser as resolved. */
export function pairedDorsalGun(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | { high: IStripResult; low: IStripResult; studio: Plan; board: Plan }
  | undefined {
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    status.issues ||
    status.weapons.length !== 2 ||
    [high, low].some((s) => s.removals.length !== 1 || s.warnings.length !== 1)
  )
    return;
  const root = high.removals[0],
    other = low.removals[0];
  if (
    root.rear ||
    root.kind !== 'shell' ||
    other.kind !== 'shell' ||
    (root.location !== L.RIGHT_ARM && root.location !== L.LEFT_ARM) ||
    !pairedBarrel(other, root)
  )
    return;
  const right = root.location === L.RIGHT_ARM;
  const location = right ? L.RIGHT_TORSO : L.LEFT_TORSO;
  const target = { location, rear: false };
  const missing = removalShortfall(target, 0, 1);
  if ([high, low].some((s) => s.warnings[0] !== missing)) return;
  const style = (loc: L) => {
    const gun = status.weapons.find(
      (w) => w.location === loc && w.isRearMounted === false,
    );
    if (gun) return parseStyle(gun.style);
  };
  const arm = style(root.location),
    torso = style(location);
  if (
    arm?.family !== 'laser' ||
    torso?.family !== 'laser' ||
    arm.variant !== torso.variant ||
    arm.size >= torso.size
  )
    return;
  const studio = inspect(high, geometry, right);
  const board = studio && inspect(low, geometry, right);
  if (!studio || !board) return;
  const move = (strip: IStripResult) => ({
    ...strip,
    removals: [{ ...strip.removals[0], location }],
    warnings: [removalShortfall(root, 0, 1)],
  });
  return { high: move(high), low: move(low), studio, board };
}
