/**
 * An upturned forearm can mask just one edge of a free launcher while the
 * center of the module stays clear. Only refit the affected single racks,
 * and name the ones which stay covered.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  sculpt,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  MODULE_STYLES,
  sculptModule,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  CELL_END_RADIUS,
  cellBoreRadius,
} from '@/components/gameplay/miniatureAssets/weapons/racks';
import {
  gunFactors,
  type IGunFactors,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  composeFrames,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  isBareShoulder,
  isWholeArmLauncherSeat,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  launcherPivot,
  MAX_LAUNCHER_DIP,
  type IWeaponLayout,
} from '@/components/gameplay/miniatureHierarchy/weaponLayouts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable, Loadout } from './refine';

import { crosses, meshTree } from '../mounts/checks';
import { lipHeight } from './launcherClearance';
import { seatContact } from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { createClearanceCheck } from './verifyClearance';
import { supportedDrop } from './wristClearance';

/** Each sculpted tube has a concentric dark floor and a steel lip. Read the
 * actual rack geometry so variants with different grids and depths do not
 * need a second size table. A partial set cannot prove an unobstructed fit.
 * The factors give the rack at another size than the module's. */
function openings(
  style: ModuleStyle,
  level: MountLevel,
  recessed = false,
  { across, along }: Pick<IGunFactors, 'across' | 'along'> = {
    across: 1,
    along: 1,
  },
) {
  const parts = sculpt(level, (f) => sculptModule(f, style));
  const floors = parts.filter((p) => p.id.startsWith('sample/well/'));
  const lips = parts.filter((p) => p.id.startsWith('sample/lip/'));
  if (
    floors.length !== launcherOpenings(style) ||
    lips.length !== floors.length
  )
    return;
  const front = lips[0].center[1] + lips[0].size[1] / 2;
  if (lips.some((p) => Math.abs(p.center[1] + p.size[1] / 2 - front) > 1e-6))
    return;
  const start =
    along *
    (recessed
      ? Math.min(...floors.map((p) => p.center[1] + p.size[1] / 2))
      : front);
  const wells = floors.map(({ center, size }) => ({
    x: across * center[0],
    z: across * center[2],
    radius: (across * size[0]) / (2 * CELL_END_RADIUS),
  }));
  const sleeves = wells.map((well) => ({
    ...well,
    radius: well.radius / (2 * cellBoreRadius(1)),
  }));
  const x = Math.max(...sleeves.map((w) => Math.abs(w.x) + w.radius));
  const z = Math.max(...sleeves.map((w) => Math.abs(w.z) + w.radius));
  const outline = [
    [-x, -z],
    [x, -z],
    [x, z],
    [-x, z],
  ] as const;
  return (body: readonly IMiniatureSurface[], frame: IFrame, full = false) =>
    lipHeight(
      {
        frame,
        width: 2 * x,
        height: 2 * z,
        outline,
        wells: full ? sleeves : wells,
      },
      body,
      start,
    )?.blocked;
}

/** The measured forearm must reach above and across the same shoulder.
 * An uncovered gun, a pod or an adjacent shoulder is not a candidate. */
function overheadArm(seat: ISeatHardpoint, table: GalleryTable) {
  if (
    table.configuration !== C.BIPED ||
    !isBareShoulder(seat) ||
    seat.weaponLayouts ||
    seat.launcherGrade !== undefined
  )
    return;
  const arm = seat.section === S.LEFT_TORSO ? S.LEFT_FOREARM : S.RIGHT_FOREARM;
  const rest = seat.anchor.rest;
  for (const other of table.hardpoints) {
    const fit = other.barrelFit;
    if (
      other.section !== arm ||
      !fit ||
      fit.estimated ||
      other.anchor.rest.forward[2] <= 0
    )
      continue;
    const [x, y, z] = applyFrame(invertFrame(rest), seatContact(other));
    if (
      y > HEEL_INSET &&
      z > 0 &&
      2 * Math.abs(x) * rest.scale <= fit.width * other.anchor.rest.scale
    )
      return arm;
  }
}

/** A short rack can end below an overhanging gun pod. Check every tube
 * from its recessed floor and translate only the affected replacement.
 * This leaves the sculpted barrel's length, pitch and seat unchanged. */
function clearArmRacks(
  table: GalleryTable,
  seat: ISeatHardpoint,
  body: readonly IMiniatureSurface[],
  level: MountLevel,
  sizing: IGunSizing,
  warnings: string[],
  loadouts: readonly Loadout[],
  reference?: readonly ISeatHardpoint[],
): ISeatHardpoint {
  if (
    seat.weaponLayouts ||
    !table.sectionCuts ||
    table.hardpoints.some(
      (s) =>
        s !== seat && s.location === seat.location && s.facing === seat.facing,
    )
  )
    return seat;
  const styles = new Set<ModuleStyle>();
  for (const row of loadouts) {
    const mounted = row.filter(
      (m) => m.location === seat.location && !m.isRearMounted,
    );
    if (mounted.length !== 1) continue;
    const style = weaponModuleStyle(mounted[0]);
    if (isLauncherStyle(style)) styles.add(style);
  }
  if (!styles.size) return seat;
  const mesh = stripMesh(body, seat.group);
  const [x, , z] = seatContact(seat);
  const plate = frontFace(mesh, undefined, x, z, 1).shell;
  if (plate === undefined) return seat;
  const without = segmentBodySurfaces(
    body,
    sectionSubtree(seat.section, table.configuration),
    table.sectionCuts,
  ).surfaces;
  const verifier = createClearanceCheck(body, level, sizing);
  const layouts: IWeaponLayout[] = [];
  const original = seat.anchor.rest;
  const prior = reference?.find((s) => s.id === seat.id)?.weaponLayouts;
  for (const style of styles) {
    const blocked = openings(style, level, true);
    const target = prior?.find(
      (l) => l.slots.length === 1 && l.slots[0].style === style,
    )?.slots[0].frame.origin[2];
    if (!blocked || (!blocked(body, original) && target === undefined))
      continue;
    const layout =
      (!reference || target !== undefined) &&
      blocked(without, original) === false &&
      supportedDrop(
        seat,
        style,
        { mesh, plate, level, sizing },
        verifier,
        (rest) => blocked(body, rest, true) === false,
        target,
      );
    if (layout) layouts.push(layout);
    else warnings.push('arm-rack-clearance:' + seat.id + '@' + style);
  }
  return layouts.length ? { ...seat, weaponLayouts: layouts } : seat;
}

const RAISED = 'raised-arm-clearance:';

/** A stock rack named above is a gap of its variant, like any covered
 * muzzle. `place` seats a loadout; one gun stands on such a shoulder. */
export function addRaisedArmGaps(
  warnings: readonly string[],
  loadouts: readonly Loadout[],
  place: (loadout: Loadout) => readonly ICustomWeaponPlacement[],
  stockIssues: readonly string[][],
): void {
  if (!warnings.some((w) => w.startsWith(RAISED))) return;
  loadouts.forEach((loadout, i) => {
    for (const { hardpointId, style } of place(loadout)) {
      const issue = 'blocked:' + hardpointId + '[0]';
      if (
        warnings.includes(RAISED + hardpointId + '@' + style) &&
        !stockIssues[i].includes(issue)
      )
        stockIssues[i].push(issue);
    }
  });
}

export function fitRaisedArmClearance(
  table: GalleryTable,
  body: readonly IMiniatureSurface[],
  level: MountLevel,
  sizing: IGunSizing,
  warnings: string[],
  loadouts: readonly Loadout[] = [],
  reference?: readonly ISeatHardpoint[],
): ISeatHardpoint[] {
  return table.hardpoints.map((seat) => {
    if (isWholeArmLauncherSeat(table, seat))
      return clearArmRacks(
        table,
        seat,
        body,
        level,
        sizing,
        warnings,
        loadouts,
        reference,
      );
    const arm = overheadArm(seat, table);
    if (!arm || !table.sectionCuts?.some((cut) => cut.section === arm))
      return seat;
    const without = segmentBodySurfaces(
      body,
      sectionSubtree(arm, table.configuration),
      table.sectionCuts,
    ).surfaces;
    const support = meshTree(without);
    const verifier = createClearanceCheck(body, level, sizing);
    const layouts: IWeaponLayout[] = [];
    const rest = seat.anchor.rest;
    for (const style of MODULE_STYLES.filter(isLauncherStyle)) {
      const blocked = openings(style, level);
      // The dip is the best effort, chosen on the module.
      let aim = rest;
      if (blocked?.(body, rest) && blocked(without, rest) === false)
        for (let degrees = 1; degrees <= MAX_LAUNCHER_DIP; degrees++) {
          const frame = launcherPivot(
            -Math.tan((degrees * Math.PI) / 180),
            HEEL_INSET,
          );
          if (blocked(body, composeFrames(rest, frame), true) !== false)
            continue;
          const layout = { slots: [{ style, frame }] };
          const candidate = { ...seat, weaponLayouts: [layout] };
          const check = verifier.inspect({ seat: candidate, styles: [style] });
          if (
            check.issues.length ||
            check.contacts.length !== 1 ||
            !crosses(check.contacts[0], support)
          )
            continue;
          layouts.push(layout);
          aim = composeFrames(rest, frame);
          break;
        }
      // The rack is drawn at table size, in body units. Name every one which
      // the body still covers there.
      const drawn = openings(style, level, false, gunFactors(style, sizing));
      if (drawn?.(body, { ...aim, scale: 1 }) !== false)
        warnings.push(RAISED + seat.id + '@' + style);
    }
    return layouts.length ? { ...seat, weaponLayouts: layouts } : seat;
  });
}
