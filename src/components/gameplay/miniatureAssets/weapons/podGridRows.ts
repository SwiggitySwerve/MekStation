/**
 * Replacement grids read from a printed bank: its rows, shelves and rims.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from './index';

/**
 * Stock uses the artist's perimeter. A larger rack can occupy a taller
 * plate when the same pod has a measured, unobstructed mounting surface.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  podBounds,
  rimClearance,
  type IPodProfile,
  type IPodWell,
} from '../../miniatureHierarchy/podProfile';
import {
  BodyRegion,
  podFaceGrid,
  launcherOpenings,
  shortPodRows,
} from './layout';

/** A forward-drilled plate can have sloping rows in seat coordinates.
 * When a larger insert adds columns, preserve the printed row endpoints
 * instead of trading their spread for a marginally larger diameter. */
export function drilledRows(
  { outline, wells, boreSlope }: IPodProfile,
  n: number,
  style: ModuleStyle,
  region: BodyRegion,
): IPodWell[] | undefined {
  if (!boreSlope || !wells || n <= wells.length) return;
  const { width, height } = podBounds(outline);
  const { columns } = podFaceGrid(style, region, width, height);
  const rows = n / columns;
  const count = wells.length / rows;
  if (
    rows < 2 ||
    !Number.isInteger(rows) ||
    count < 2 ||
    !Number.isInteger(count)
  )
    return;
  const ordered = [...wells].sort((a, b) => b.z - a.z);
  const cells: IPodWell[] = [];
  for (let i = 0; i < ordered.length; i += count) {
    // Each row must cross a common horizontal line and be clearly
    // separated from the next one, even at the tilted ends.
    const row = ordered.slice(i, i + count);
    const top = row[0],
      bottom = row[count - 1],
      next = ordered[i + count];
    if (
      top.z - bottom.z > Math.min(...row.map((w) => w.radius)) ||
      (next && bottom.z - next.z < bottom.radius + next.radius)
    )
      return;
    row.sort((a, b) => a.x - b.x);
    const a = row[0],
      b = row[count - 1];
    const dx = (b.x - a.x) / (columns - 1);
    const dz = (b.z - a.z) / (columns - 1);
    const radius = Math.hypot(dx, dz) / 2;
    for (let j = 0; j < columns; j++) {
      const x = a.x + j * dx,
        z = a.z + j * dz;
      if (rimClearance(outline, x, z) < radius) return;
      cells.push({ x, z, radius });
    }
  }
  return cells;
}

/** A raised cluster within a row is not a separate bank. */
function separateRows({ wells, raisedStyle }: IPodProfile) {
  if (!raisedStyle || !wells) return;
  const lower = wells.filter((w) => !w.extension);
  const upper = wells.filter((w) => w.extension);
  if (!lower.length || !upper.length) return;
  const top = Math.max(...lower.map((w) => w.z + w.radius));
  const bottom = Math.min(...upper.map((w) => w.z - w.radius));
  if (bottom >= top) return { lower, upper, top, bottom };
}

/** Reuse the lower openings when they alone fit the replacement. */
export function measuredBank(
  profile: IPodProfile,
  n: number,
): readonly IPodWell[] | undefined {
  if (profile.wells?.length === n) return profile.wells;
  const rows = separateRows(profile);
  if (rows?.lower.length === n) return rows.lower;
}

/** A deep roof ledge stays behind the extended stock tubes. A flat
 * replacement would put its upper row inside that ledge. Require two
 * shoulders and a full radius of stand-off on every raised mouth. */
export function lowerShelf(
  profile: IPodProfile,
  style: ModuleStyle,
): IPodProfile['outline'] | undefined {
  const { outline, raisedStyle } = profile;
  if (!raisedStyle || style === raisedStyle || outline.length !== 8) return;
  const rows = separateRows(profile);
  if (
    !rows ||
    launcherOpenings(style) === rows.lower.length ||
    rows.upper.some((w) => w.extension! < w.radius)
  )
    return;
  const ledge = outline.filter(([, z]) => z >= rows.top && z <= rows.bottom);
  if (ledge.length !== 4) return;
  const { left, right, bottom, width } = podBounds(outline);
  const edge = ledge[0][1];
  const tolerance = width * 1e-6;
  if (ledge.some(([, z]) => Math.abs(z - edge) > tolerance)) return;
  const rim = [
    [left, bottom],
    [right, bottom],
    [right, edge],
    [left, edge],
  ] as const;
  if (
    rim.every(([x, z]) =>
      outline.some(([a, b]) => Math.hypot(x - a, z - b) <= tolerance),
    )
  )
    return rim;
}

/** When several sites have equal edge clearance, sorting by radius can
 * select one side of a symmetric plate. Require both reflected partners. */
export function balancedCells(
  outline: IPodProfile['outline'],
  cells: readonly IPodWell[],
): boolean {
  const { left, right, bottom, top } = podBounds(outline);
  const tolerance = cells[0].radius * 1e-6;
  const has = (x: number, z: number) =>
    cells.some((c) => Math.hypot(c.x - x, c.z - z) < tolerance);
  return cells.every(
    ({ x, z }) => has(left + right - x, z) && has(x, bottom + top - z),
  );
}

/** One row below a fold can take a centered short line. Keep the printed
 * column axes above it and leave clear metal on both sides of the bend. */
export function rampRows(
  { outline, wells, ramp }: IPodProfile,
  n: number,
): IPodWell[] | undefined {
  if (!ramp || !wells || n <= wells.length) return;
  const toe = wells.filter((w) => w.z < ramp.bend).sort((a, b) => a.x - b.x);
  const rows = shortPodRows(n, toe.length);
  if (!rows) return;
  const z = toe.reduce((sum, w) => sum + w.z, 0) / toe.length;
  const pitch = (podBounds(outline).top - ramp.bend) / (rows - 1);
  const cells: Pick<IPodWell, 'x' | 'z'>[] = [];
  let radius = Math.min(pitch / 2, ramp.bend - z);
  for (const [i, t] of toe.entries()) {
    // Every column axis must pass through a full set of printed mouths.
    const column = wells.filter((w) => Math.abs(w.x - t.x) < w.radius);
    if (
      column.length * toe.length !== wells.length ||
      Math.abs(t.z - z) >= t.radius
    )
      return;
    if (i) {
      const previous = toe[i - 1].x;
      radius = Math.min(radius, (t.x - previous) / 2);
      cells.push({ x: (t.x + previous) / 2, z });
    }
    for (let j = 0; j < rows - 1; j++)
      cells.push({ x: t.x, z: ramp.bend + (j + 0.5) * pitch });
  }
  for (const c of cells)
    radius = Math.min(radius, rimClearance(outline, c.x, c.z));
  if (radius > 0) return cells.map((c) => ({ ...c, radius: radius * 0.98 }));
}

/** A round shoulder surrounding a center mouth and four outer wells can
 * project into replacement tubes near the edge. Fit the new grid inside
 * the smallest concentric copy of the lip enclosing the printed bank.
 * Use a diameter, not the local axes, so the builder and rolled seat
 * agree on the same footprint. Leave the backing at its original size. */
export function drumGridRim({
  outline,
  wells,
}: IPodProfile): IPodProfile['outline'] | undefined {
  if (wells?.length !== 5) return;
  let diameter = 0,
    cx = 0,
    cz = 0;
  for (const [i, [x, z]] of outline.entries())
    for (let j = 0; j < i; j++) {
      const [u, v] = outline[j];
      const span = Math.hypot(x - u, z - v);
      if (span <= diameter) continue;
      diameter = span;
      cx = (x + u) / 2;
      cz = (z + v) / 2;
    }
  const distance = (x: number, z: number) => Math.hypot(x - cx, z - cz);
  const inside = rimClearance(outline, cx, cz);
  const radius = diameter / 2;
  // Require a circular rim, no long chord or reentrant notch, and a
  // full well radius of shoulder beyond the original apertures.
  if (
    !(inside >= radius * 0.95 && radius > 0) ||
    outline.some(
      ([x, z]) => Math.abs(distance(x, z) - radius) > radius * 0.01,
    ) ||
    wells.filter((w) => distance(w.x, w.z) < w.radius).length !== 1
  )
    return;
  const extent = Math.max(...wells.map((w) => distance(w.x, w.z) + w.radius));
  if (inside - extent < Math.min(...wells.map((w) => w.radius))) return;
  const scale = extent / inside;
  return outline.map(([x, z]) => [
    cx + (x - cx) * scale,
    cz + (z - cz) * scale,
  ]);
}
