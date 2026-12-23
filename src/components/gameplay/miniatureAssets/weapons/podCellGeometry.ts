/**
 * Shared dimensions for the emitted launcher and its carrier clearance check.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import {
  isArmLocation,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';

import type { ModuleStyle } from './styles';

import { HEEL_INSET, type IPodFace } from '../../miniatureHierarchy/hardpoints';
import { BodyRegion } from './layout';
import { profileLayout } from './podProfile';
import {
  CELL_DEPTH,
  cellBoreRadius,
  DEFAULT_BORE,
  MIN_PITCH,
} from './rackCells';

type Layout = ReturnType<typeof profileLayout>;

interface IPodCellGeometry {
  readonly diameter: number;
  readonly depthScale: number;
  readonly grid: Layout['cells'];
  readonly plate: Layout['plate'];
  readonly measured: Layout['plate']['wells'];
  readonly recess: number;
  /** Clear width of the first tube, as `cells` draws it. */
  readonly mouth: number;
}

/** Tubes of the table size on the reviewed tube centers. Centers closer than
 * the table allows spread about their middle, past the bay if need be. */
function tubeGrid(cells: Layout['cells'], tube: number) {
  let pitch = Infinity;
  for (const [i, a] of cells.entries())
    for (const b of cells.slice(i + 1))
      pitch = Math.min(pitch, Math.hypot(a.x - b.x, a.z - b.z));
  const spread = Math.max(1, tube / MIN_PITCH / pitch);
  const middle = (axis: 'x' | 'z') =>
    cells.reduce((sum, cell) => sum + cell[axis], 0) / cells.length;
  const [x, z] = [middle('x'), middle('z')];
  return {
    grid: cells.map((cell) => ({
      ...cell,
      x: x + (cell.x - x) * spread,
      z: z + (cell.z - z) * spread,
    })),
    radius: tube / 2,
    moved: spread > 1,
    // The default steel lip of a tube this wide, inside the tube spacing.
    diameter: Math.min(tube / (2 * DEFAULT_BORE), pitch * spread),
  };
}

export function launcherRegion(location: MechLocation): BodyRegion {
  return isArmLocation(location)
    ? BodyRegion.Arm
    : isLegLocation(location)
      ? BodyRegion.Leg
      : BodyRegion.Torso;
}

export function podCellGeometry(
  pod: IPodFace,
  coverDepth: number,
  style: ModuleStyle,
  region: BodyRegion,
  tube?: number,
): IPodCellGeometry | undefined {
  if (!pod.profile) return;
  const { plate, cells: fitted } = profileLayout(pod.profile, style, region);
  if (!fitted.length) return;
  const table = tube === undefined ? undefined : tubeGrid(fitted, tube);
  const grid = table?.grid ?? fitted;
  const measured = table
    ? grid.map((well) => ({ ...well, radius: table.radius }))
    : plate.wells?.length === grid.length
      ? plate.wells
      : undefined;
  const flat = !plate.ramp && !grid.some((well) => well.extension);
  const span = table?.diameter ?? grid[0].radius * 2;
  const depthLimit = Math.min(span, coverDepth * 1.9);
  // A shallow, flat insert may still span full-size printed bores. Shorten
  // its sleeves along the axis while preserving the lip and support plane.
  const diameter = table?.diameter ?? (measured && flat ? span : depthLimit);
  const recessRatio = 0.4;
  const nominal = depthLimit * recessRatio;
  const sleeveDepth = diameter * recessRatio;
  // Leave room behind the dark ends when the supporting cap is uneven.
  const room = pod.front - HEEL_INSET;
  const available =
    flat && room > 0 && room < nominal
      ? room * Math.max(0.5, room / nominal)
      : nominal;
  // Original mouths avoid the shield. A replacement grid can put a
  // tube directly above it even when the entire front rim is clear.
  const printed = plate.wells?.length === grid.length && !table?.moved;
  const clearance =
    !printed && plate.shieldClearance !== undefined
      ? Math.min(available, plate.shieldClearance)
      : available;
  // The sleeve's heel extends behind its backing. Limit its entire
  // length for a converging socket, including a matching stock bank.
  const recess =
    plate.maxSleeveDepth === undefined
      ? clearance
      : Math.min(clearance, (plate.maxSleeveDepth * recessRatio) / CELL_DEPTH);
  const depthScale = Math.min(1, recess / sleeveDepth);
  const mouth = 2 * cellBoreRadius(diameter, measured?.[0].radius);
  return { diameter, depthScale, grid, plate, measured, recess, mouth };
}
