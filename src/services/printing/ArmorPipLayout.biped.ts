/**
 * Fit generated rows to the printed ink on the default biped.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { logger } from '@/utils/logger';

import { bipedOutlines, rowAllows } from './ArmorPipLayout.contour';
import { limbArmorPattern } from './ArmorPipLayout.limbs';
import { processStandardLayout } from './ArmorPipLayout.processing';
import { Bounds, type ProcessLayoutParams } from './ArmorPipLayout.types';

interface IRow {
  first: number;
  last: number;
  y: number;
  count: number;
}
interface IFit {
  rows: IRow[];
  limb?: ReturnType<typeof limbArmorPattern>;
  layout: ProcessLayoutParams;
  pen: number;
  bands: Bounds[];
  outlines: ReturnType<typeof bipedOutlines>;
}

// Overlapping guide rectangles are samples of one region. A disk may span
// a seam, but its rim must stay within the union on either side of the seam.
function bands(regions: Bounds[]) {
  const cuts = [...new Set(regions.flatMap((r) => [r.top, r.bottom]))].sort(
    (a, b) => a - b,
  );
  return cuts.slice(1).map((bottom, i) => {
    const top = cuts[i];
    const live = regions.filter((r) => r.top < bottom && r.bottom > top);
    return new Bounds(
      Math.min(...live.map((b) => b.left)),
      top,
      Math.max(...live.map((b) => b.right)),
      bottom,
    );
  });
}

const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n));

// The ink extends half a pen beyond each radius. Leave an extra quarter
// pen against the guides and another half against an actual printed line.
const guidePadding = (pen: number) => pen / 2 + pen / 4;
const allowedCenters = (fit: IFit, y: number, inset: number) =>
  rowAllows(fit.outlines, y, inset + fit.pen / 2);

function placeRow(fit: IFit, row: IRow, y: number, guide: number) {
  const need = 2 * guide * (row.count - 1);
  let left = -Infinity,
    right = Infinity;
  for (const band of fit.bands) {
    const dy = Math.max(0, band.top - y, y - band.bottom);
    if (dy >= guide) continue;
    const dx = Math.sqrt(guide * guide - dy * dy);
    left = Math.max(left, band.left + dx);
    right = Math.min(right, band.right - dx);
    if (right - left < need) return;
  }
  if (!Number.isFinite(left) || !Number.isFinite(right)) return;
  const allowed = allowedCenters(fit, y, guide);
  const step = fit.pen / 8;
  while (right - left >= need && !allowed(left)) left += step;
  while (right - left >= need && !allowed(right)) right -= step;
  if (right - left < need) return;
  const span = clamp(row.last - row.first, need, right - left);
  const first = clamp((row.first + row.last - span) / 2, left, right - span);
  const dx = span / Math.max(1, row.count - 1);
  for (let i = 0; i < row.count; i++) if (!allowed(first + i * dx)) return;
  return { first, y, dx, count: row.count };
}

function fitRows(fit: IFit, radius: number) {
  const { layout, rows, pen } = fit;
  const inset = radius + guidePadding(pen),
    pitch = 2 * inset;
  if (fit.limb) {
    // Move no individual dot off its track. Reduce all radii together if
    // either printed outline comes too close to a row.
    for (const { first, y, count, dx } of fit.limb.rows) {
      const allowed = allowedCenters(fit, y, inset);
      for (let i = 0; i < count; i++) if (!allowed(first + i * dx)) return;
    }
    return fit.limb.rows;
  }
  let minY = layout.bounds.top + inset;
  const result = [];
  for (const [i, row] of rows.entries()) {
    const maxY = layout.bounds.bottom - inset - (rows.length - 1 - i) * pitch;
    if (minY > maxY) return;
    const y = clamp(row.y, minY, maxY);
    let actual = placeRow(fit, row, y, inset);
    // Search at most one guide height away. Never invent, split or discard a row.
    for (
      let delta = pen / 4;
      !actual && delta <= layout.avgHeight;
      delta += pen / 4
    ) {
      if (y - delta >= minY) actual = placeRow(fit, row, y - delta, inset);
      if (!actual && y + delta <= maxY)
        actual = placeRow(fit, row, y + delta, inset);
    }
    if (!actual) return;
    result.push(actual);
    minY = actual.y + pitch;
  }
  return result;
}

export function processBipedLayout(
  layout: ProcessLayoutParams,
  group: Element,
  pen: number,
): void {
  // Keep only the row proposals until an entire location fits. This leaves
  // the original layout available without partially painted or duplicate dots.
  const rows: IRow[] = [];
  const outlines = bipedOutlines(group);
  const limb =
    outlines.length &&
    layout.bounds.width > 0 &&
    layout.bounds.height > 0 &&
    !layout.negativeRegions.size
      ? limbArmorPattern(layout, group.id, guidePadding(pen))
      : undefined;
  let radius = limb?.radius ?? 0;
  if (!limb)
    processStandardLayout({
      ...layout,
      drawPip: (left, top, r) => {
        radius = r;
        const x = left + r,
          y = top + r;
        const prev = rows[rows.length - 1];
        if (prev?.y === y) {
          prev.last = x;
          prev.count++;
        } else rows.push({ first: x, last: x, y, count: 1 });
      },
    });
  const minimum = pen * 1.5; // Leave a writable center at least two pen widths across.
  if (
    (limb || rows.length) &&
    Number.isFinite(pen) &&
    pen > 0 &&
    radius >= minimum &&
    !layout.negativeRegions.size
  ) {
    const fit: IFit = {
      layout,
      rows,
      limb,
      pen,
      bands: limb ? [] : bands([...layout.regions.values()]),
      outlines,
    };
    let placed = fitRows(fit, radius);
    if (!placed) {
      let high = radius;
      radius = minimum;
      placed = fitRows(fit, radius);
      while (placed && high - radius > 0.01) {
        const candidate = (high + radius) / 2;
        const trial = fitRows(fit, candidate);
        if (trial) {
          radius = candidate;
          placed = trial;
        } else high = candidate;
      }
    }
    if (placed) {
      for (const { first, dx, y, count } of placed) {
        for (let i = 0; i < count; i++)
          layout.drawPip(first + i * dx - radius, y - radius, radius);
      }
      return;
    }
  }
  logger.warn(
    'Unable to fit ' +
      layout.pipCount +
      ' points in ' +
      group.id +
      '. Keeping the original draft layout.',
  );
  processStandardLayout(layout);
}
