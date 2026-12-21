/**
 * A laser can sit inside an armor ring whose reduced opening clips
 * wider custom muzzles. Keep the artist seat, aim and stock exposure intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  MODULE_STYLES,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons/styles';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { GalleryTable } from './refine';

import { armHousingLimit } from './armLensRim';
import { barrelAxesAgree, matchesBarrel } from './barrels';
import { housingLip } from './clearanceFit';
import { completeRemoval, type IGalleryPrint } from './selection';
import { createClearanceCheck } from './verifyClearance';

export interface ICenterLens {
  readonly location: L;
  readonly axis: IBarrelAxis;
  readonly board: readonly IMiniatureSurface[];
  readonly reserved: ReadonlySet<ModuleStyle>;
}

export function pairedCenterLens(
  choice: IGalleryPrint,
): ICenterLens | undefined {
  const { geometry, score, studio, board, stock, stockId } = choice;
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    !completeRemoval(score) ||
    score.paired !== 1
  )
    return;
  const weapon = stock.find((row) => row.id === stockId)?.status.weapons[0];
  if (
    weapon?.style !== 'laser.er.s3' ||
    weapon.location !== L.CENTER_TORSO ||
    weapon.isRearMounted !== false
  )
    return;
  for (const { strip, paired } of [studio, board]) {
    const [root] = paired;
    if (
      strip.warnings.length ||
      strip.removals.length !== 1 ||
      paired.length !== 1 ||
      root.location !== L.CENTER_TORSO ||
      root.rear ||
      root.kind !== 'shell' ||
      root.capTriangles ||
      root.openings ||
      root.stockPiece ||
      !root.axis ||
      root.axis.reach >= Math.min(root.axis.width, root.axis.height) / 4
    )
      return;
  }
  const axis = studio.paired[0].axis!;
  if (!barrelAxesAgree(axis, board.paired[0].axis!)) return;
  const reserved = new Set(
    stock.flatMap((row) =>
      row.status.weapons
        .filter((w) => w.location === L.CENTER_TORSO && !w.isRearMounted)
        .map((w) => w.style),
    ),
  );
  return {
    location: L.CENTER_TORSO,
    axis,
    board: board.strip.surfaces,
    reserved,
  };
}

export function fitCenterLensRim(
  table: GalleryTable,
  lens: ICenterLens | undefined,
  surfaces: readonly IMiniatureSurface[],
  level: MountLevel,
  reference?: readonly ISeatHardpoint[],
): GalleryTable {
  if (!lens) return table;
  const seats = table.hardpoints.filter(
    (s) => s.location === lens.location && matchesBarrel(s, lens.axis),
  );
  const [seat] = seats;
  if (
    seats.length !== 1 ||
    !seat.barrelFit ||
    seat.barrelFit.rim ||
    seat.barrelFit.housingScale
  )
    return table;
  // Discover styles once on the simplified housing. Verify the same
  // obstructions against the real board seat when its turn comes.
  const board = level === MountLevel.Board ? surfaces : lens.board;
  const check = createClearanceCheck(board, MountLevel.Board);
  const styles =
    level === MountLevel.Board
      ? reference?.find((s) => s.id === seat.id && matchesBarrel(s, lens.axis))
          ?.barrelFit?.rim?.styles
      : MODULE_STYLES.filter((style) => {
          if (lens.reserved.has(style) || isLauncherStyle(style)) return false;
          const { issues } = check.inspect({ seat, styles: [style] });
          return (
            issues.length === 1 && issues[0] === 'blocked:' + seat.id + '[0]'
          );
        });
  if (!styles?.length) return table;
  const lip = housingLip(board, seat, { level: MountLevel.Board, styles });
  if (!lip) return table;
  const measured =
    level === MountLevel.Board ? lip : housingLip(surfaces, seat);
  if (!measured) return table;
  const housingScale = armHousingLimit(board, seat, styles, lip.front);
  const next = {
    ...seat,
    barrelFit: {
      ...seat.barrelFit,
      rim: { front: measured.front, styles },
      ...(housingScale ? { housingScale, housingStyles: styles } : {}),
    },
  };
  const local =
    level === MountLevel.Board ? check : createClearanceCheck(surfaces, level);
  if (
    styles.some(
      (style) => local.inspect({ seat: next, styles: [style] }).issues.length,
    )
  )
    return table;
  return {
    ...table,
    hardpoints: table.hardpoints.map((s) => (s === seat ? next : s)),
  };
}
