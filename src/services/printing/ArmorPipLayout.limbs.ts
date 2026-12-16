/**
 * Local print policy for generated biped armor. The template already rotates
 * each limb down its long axis and reflects the opposite side.
 * mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985
 * templates_us/mek_biped_default.svg:3244-3707 and
 * templates_iso/mek_biped_default.svg:3264-3727.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import type { ProcessLayoutParams } from './ArmorPipLayout.types';

import { DEFAULT_PIP_SIZE } from './ArmorPipLayout.processing';

// Perpendicular spacing for a half-step stagger on an equilateral grid.
const STAGGER = Math.sqrt(3) / 2;

interface ILimbRow {
  first: number;
  dx: number;
  count: number;
  y: number;
}

interface ILimbPattern {
  rows: ILimbRow[];
  radius: number;
}

// In a crowded draft the fixed pen width can consume the space between rings.
function ringRadius(pitch: number, padding: number) {
  return Math.min(pitch * DEFAULT_PIP_SIZE, pitch / 2 - padding);
}

function singleColumn(
  layout: ProcessLayoutParams,
  x: number,
  padding: number,
): ILimbPattern {
  const { bounds, avgHeight, pipCount } = layout;
  const dy = Math.min(bounds.height / pipCount, avgHeight * 1.5);
  const rows = Array.from({ length: pipCount }, (_, i) => ({
    first: x,
    dx: 0,
    count: 1,
    y: bounds.centerY + (i - (pipCount - 1) / 2) * dy,
  }));
  return { rows, radius: ringRadius(Math.min(avgHeight, dy), padding) };
}

/** Keep the same tracks through thigh, calf and ankle, like the 42-point leg. */
function leg(
  layout: ProcessLayoutParams,
  padding: number,
): ILimbPattern | undefined {
  const { bounds, avgHeight, pipCount } = layout;
  const regions = [...layout.regions.values()];
  const left = Math.max(...regions.map((r) => r.left));
  const right = Math.min(...regions.map((r) => r.right));
  const width = right - left;
  if (width <= 0) return;
  const thigh = regions[0].width;
  const columns = Math.round(
    Math.sqrt((pipCount * thigh) / (bounds.height * STAGGER)),
  );
  if (columns < 2) return singleColumn(layout, (left + right) / 2, padding);

  // A pair of staggered rows fills every column once. On three tracks
  // one extra mark starts in the middle and two start on the outer tracks.
  const remainder = pipCount % columns;
  const firstColumn = remainder > Math.floor(columns / 2) ? 0 : 1;
  const rowCount =
    2 * Math.floor(pipCount / columns) +
    Math.ceil(remainder / Math.ceil(columns / 2));
  const dy = Math.min(bounds.height / (rowCount + 1), avgHeight * 0.75);
  const pitch = Math.min(avgHeight, 2 * dy, width / (columns * STAGGER));
  const radius = ringRadius(pitch, padding);
  const inset = radius + padding;
  const dx = Math.min((width - 2 * inset) / (columns - 1), 2 * STAGGER * dy);
  if (dx < inset || Math.hypot(dx, dy) < 2 * inset) return;
  const origin = (left + right - (columns - 1) * dx) / 2;
  const rows: ILimbRow[] = [];
  let remaining = pipCount;
  for (let i = 0; i < rowCount; i++) {
    const column = (firstColumn + i) % 2;
    const count = Math.min(remaining, Math.ceil((columns - column) / 2));
    rows.push({
      first: origin + column * dx,
      dx: 2 * dx,
      count,
      y: bounds.centerY + (i - (rowCount - 1) / 2) * dy,
    });
    remaining -= count;
  }
  return { rows, radius };
}

/** Cut a strip of diamonds along the arm. */
function arm(layout: ProcessLayoutParams, padding: number): ILimbPattern {
  const { bounds, avgHeight, pipCount } = layout;
  // A pair of half-step rows visits every column. Match the strip's aspect
  // ratio to the whole arm so the joint never interrupts the diagonals.
  const columns = Math.round(
    Math.sqrt((2 * pipCount * bounds.width) / bounds.height),
  );
  if (columns < 2 || pipCount < 3)
    return singleColumn(layout, bounds.centerX, padding);

  // Two or three tracks can always use whole rows. Wider strips leave
  // room for a partial row at each end, even for an exact multiple.
  const length = (2 * pipCount) / columns;
  const rowCount = columns <= 3 ? Math.round(length) : Math.floor(length) + 1;
  const cells = rowCount * columns;
  // Start on the shorter row when it removes the sole spare site. For
  // equal five-column runs it leaves two spare sites, one per end. Trimming
  // opposite corners then gives every column the same number of marks.
  const evenTracks = columns === 5 && pipCount % columns === 0;
  const firstPhase = cells === 2 * pipCount + 1 || evenTracks ? 1 : 0;
  const surplus = Math.ceil((cells - firstPhase) / 2) - pipCount;

  // Allow a full diagonal between the outer columns and the two edges
  // combined. Reserve additional pen clearance at the indented joint.
  const maxStep = (bounds.width - 4 * padding) / (columns - 1 + Math.SQRT2);
  // Stretch the diamonds by at most 10% along the arm.
  const dy = Math.min(bounds.height / (rowCount + 1), avgHeight, maxStep * 1.1);
  const dx = Math.min(maxStep, dy);
  const center = (columns - 1) / 2;

  // Trim the outermost sites at the shoulder and wrist, splitting the
  // surplus between them. Break ties at opposite corners of the strip.
  const rows: ILimbRow[] = [];
  for (let i = 0; i < rowCount; i++) {
    const phase = (i + firstPhase) % 2;
    let trim = 0;
    if (i === 0) trim = Math.ceil(surplus / 2);
    if (i === rowCount - 1) trim = Math.floor(surplus / 2);
    const leftFirst = i === 0 || (columns % 2 === 0 && phase === 0);
    const skipped = leftFirst ? Math.ceil(trim / 2) : Math.floor(trim / 2);
    const first = phase + 2 * skipped;
    rows.push({
      first: bounds.centerX + (first - center) * dx,
      dx: 2 * dx,
      y: bounds.centerY + (i - (rowCount - 1) / 2) * dy,
      count: Math.ceil((columns - phase) / 2) - trim,
    });
  }
  return {
    rows,
    radius: ringRadius(Math.min(avgHeight, Math.hypot(dx, dy)), padding),
  };
}

export function limbArmorPattern(
  layout: ProcessLayoutParams,
  id: string,
  padding: number,
): ILimbPattern | undefined {
  if (id === 'armorPipsLL' || id === 'armorPipsRL') return leg(layout, padding);
  if (id === 'armorPipsLA' || id === 'armorPipsRA') return arm(layout, padding);
  return undefined;
}
