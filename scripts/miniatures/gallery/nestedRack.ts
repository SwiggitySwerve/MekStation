/**
 * Resolve mirrored shoulder banks and nested chest guns as a single claim.
 * A waist detail must never win a gun simply because it fit the first
 * search. Keep the original proposal on any count or geometry disagreement.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { launcherOpenings } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { IGalleryRoster, rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { galleryCutPlan } from './cuts';
import { nestedCannon, sameNestedCannon } from './nestedRackBarrel';
import { measureNestedBank, trimNestedBank } from './nestedRackFace';
import { distance } from './seats';
import { stripGalleryWeapons } from './strip';
import { removalShortfall } from './stripCandidates';
import { galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

const sides = [
  {
    sign: -1,
    location: L.LEFT_TORSO,
    limb: L.LEFT_ARM,
    arm: S.LEFT_UPPER_ARM,
    wrist: S.LEFT_FOREARM,
  },
  {
    sign: 1,
    location: L.RIGHT_TORSO,
    limb: L.RIGHT_ARM,
    arm: S.RIGHT_UPPER_ARM,
    wrist: S.RIGHT_FOREARM,
  },
] as const;
type Bank = NonNullable<ReturnType<typeof measureNestedBank>>;
type Body = readonly IMiniatureSurface[];
type Status = ReturnType<typeof rosterStatus>;

function target(status: Status, high: IStripResult, low: IStripResult) {
  if (
    status.issues ||
    status.weapons.length !== 6 ||
    status.weapons.some((m) => m.isRearMounted !== false)
  )
    return;
  const weapons = (loc: L) =>
    status.weapons
      .filter((w) => w.location === loc)
      .map((w) => w.style)
      .sort();
  const [a, b] = sides.map((s) => weapons(s.location));
  const [left, right] = sides.map((s) => weapons(s.limb));
  if (
    left.length !== 1 ||
    right.length !== 1 ||
    left[0] !== right[0] ||
    a.length !== 2 ||
    b.length !== 2 ||
    a.some((style, i) => style !== b[i]) ||
    !a.some((s) => parseStyle(s).family === 'ppc')
  )
    return;
  const rack = a.find((s) => parseStyle(s).variant === 'lrm');
  if (!rack) return;
  const openings = launcherOpenings(rack);
  for (const strip of [high, low]) {
    if (strip.warnings.length !== 2 || strip.removals.length !== 4) return;
    for (const { location, limb } of sides) {
      const missing = removalShortfall(
        { location, rear: false, openings },
        0,
        1,
      );
      const belt = strip.removals.find((r) => r.location === location);
      if (
        !strip.warnings.includes(missing) ||
        !belt ||
        belt.kind !== 'shell' ||
        belt.axis ||
        belt.rear ||
        belt.openings ||
        !strip.removals.some((r) => r.location === limb)
      )
        return;
    }
  }
  return openings;
}

function identify(
  original: Body,
  previous: IStripResult,
  geometry: IGalleryGeometry,
  roster: IGalleryRoster,
  count: number,
  reference?: readonly Bank[],
) {
  const { eye, headGroup } = galleryEyes(original, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  // Re-run only the independent arm claims, keeping the waist intact.
  const arms = stripGalleryWeapons(
    original,
    geometry,
    roster.loadout.filter((m) => sides.some((s) => s.limb === m.location)),
  );
  if (arms.warnings.length || arms.removals.length !== 2) return;
  const mesh = stripMesh(arms.surfaces, G.Upper),
    edits = new StripEdits(mesh);
  const banks: Bank[] = [],
    guns: IRemoval[] = [],
    ceilings: number[] = [];
  for (const [i, { sign, location, limb }] of sides.entries()) {
    const arm = arms.removals.find((r) => r.location === limb);
    const old = previous.removals.find((r) => r.location === limb)!;
    if (
      !arm ||
      arm.rear ||
      arm.kind !== 'shell' ||
      arm.openings ||
      arm.removedTriangles !== old.removedTriangles ||
      distance(arm.center, old.center) > 1e-5
    )
      return;
    const bank = measureNestedBank(mesh, arm, eye.lo[2], count, reference?.[i]);
    if (!bank) return;
    const { shell } = bank.outer;
    const inside = sign * (sign < 0 ? eye.lo : eye.hi)[0];
    const outside = sign * (sign < 0 ? shell.hi : shell.lo)[0];
    const gun = nestedCannon(mesh, edits, location, {
      sign,
      inside,
      outside,
      above: arm.center[2] + arm.height,
    });
    const belt = previous.removals.find((r) => r.location === location)!;
    if (
      !gun ||
      gun.center[2] - gun.height <= belt.center[2] + belt.height ||
      sign * gun.center[0] <= sign * belt.center[0] ||
      gun.center[1] <= bank.face.frame.origin[1]
    )
      return;
    // The arm gun's carrier sits below the case. Leave the bearing
    // attached to the torso and bound both arm cuts in the measured gap.
    const [x, , z] = arm.center;
    const roof = Math.max(
      ...mesh.shells
        .filter(
          (s) =>
            s.lo[0] < x &&
            s.hi[0] > x &&
            s.lo[2] < z &&
            s.hi[2] > z &&
            s.hi[2] < shell.lo[2],
        )
        .map((s) => s.hi[2]),
    );
    if (!(roof > z + arm.height && shell.lo[2] - roof < arm.height)) return;
    ceilings.push((roof + shell.lo[2]) / 2);
    banks.push(bank);
    guns.push(gun);
  }
  const [a, b] = banks.map((bank) => bank.face);
  const [x, y, z] = a.frame.origin;
  if (
    distance([-x, y, z], b.frame.origin) > a.width * 0.02 ||
    Math.abs(a.width - b.width) > a.width * 0.02 ||
    Math.abs(a.height - b.height) > a.height * 0.02 ||
    distance(a.frame.forward, b.frame.forward) > 0.02
  )
    return;
  const reach = Math.min(...banks.map((bank) => bank.diameter));
  const removals = [...arms.removals, ...guns];
  for (const [i, { location }] of sides.entries()) {
    const root = trimNestedBank(mesh, edits, location, banks[i], reach);
    if (!root) return;
    removals.push(root);
  }
  const surfaces = edits.apply(arms.surfaces);
  const { seed, refined } = galleryCutPlan(surfaces, geometry);
  const check = createSectionGeometryCheck(surfaces);
  const bounds = groupBounds(surfaces, G.Upper);
  for (const [i, { arm, wrist }] of sides.entries()) {
    const selected = refined.filter(
      (c) => c.section === arm || c.section === wrist,
    );
    if (
      selected.length !== 2 ||
      !selected.some((c) => c.section === arm) ||
      !selected.some((c) => c.section === wrist)
    )
      return;
    for (const cut of selected) {
      const { lo, hi } = cut.bounds ?? bounds;
      if (
        cut.group !== G.Upper ||
        cut.mode !== Mode.CLIP_AND_CAP ||
        (cut.bounds && !cut.clipBounds) ||
        lo[2] >= ceilings[i] ||
        hi[2] <= ceilings[i]
      )
        return;
      const j = refined.indexOf(cut);
      refined[j] = {
        ...cut,
        clipBounds: true,
        bounds: { lo, hi: [hi[0], hi[1], ceilings[i]] },
      };
      if (check(refined[j]).length) return;
    }
    if (
      !closedCascade(
        surfaces,
        refined,
        refined.find((c) => c.section === arm)!,
        geometry.configuration,
      )
    )
      return;
  }
  return {
    banks,
    guns,
    plan: { seed, refined },
    strip: { surfaces, removals, warnings: [] },
  };
}

export function pairedNestedRacks(
  studio: Body,
  board: Body,
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  roster: IGalleryRoster,
  status: Status,
):
  | {
      high: IStripResult;
      low: IStripResult;
      studio: ReturnType<typeof galleryCutPlan>;
      board: ReturnType<typeof galleryCutPlan>;
      axes: ReadonlyMap<IRemoval, IBarrelAxis>;
    }
  | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED) return;
  const count = target(status, high, low);
  if (!count) return;
  const a = identify(studio, high, geometry, roster, count);
  const b = a && identify(board, low, geometry, roster, count, a.banks);
  if (!a || !b) return;
  const axes = new Map<IRemoval, IBarrelAxis>();
  for (const [i, gun] of b.guns.entries()) {
    const axis = a.guns[i].axis;
    if (!axis || !gun.axis || !sameNestedCannon(axis, gun.axis)) return;
    axes.set(gun, axis);
  }
  return { high: a.strip, low: b.strip, studio: a.plan, board: b.plan, axes };
}
