import type { ModuleStyle } from './index';

/**
 * Stock uses the artist's perimeter. A larger rack can occupy a taller
 * plate when the same pod has a measured, unobstructed mounting surface.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  hasSinglePodNotch,
  podBounds,
  replacementRim,
  rimClearance,
  type IPodProfile,
  type IPodWell,
} from '../../miniatureHierarchy/podProfile';
import { armPodRows } from './armPodRows';
import {
  BodyRegion,
  podFaceGrid,
  prescribedPodGrid,
  launcherOpenings,
  shortPodRows,
} from './layout';

// Group edge and row directions to the nearest milliradian to absorb
// rounding in the printed mesh.
const bearing = (angle: number) => Math.round(angle * 1000) / 1000;

/** A rotated housing can hold a larger grid along its long edges. Test
 * each edge direction once, keeping the row axis closer to X than Z. */
function axes(outline: IPodProfile['outline']) {
  const angles = new Set([0]);
  for (const [i, [x, z]] of outline.entries()) {
    const [u, v] = outline[(i + 1) % outline.length];
    const a = Math.atan2(v - z, u - x);
    angles.add(bearing(a - Math.round(a / (Math.PI / 2)) * (Math.PI / 2)));
  }
  return angles;
}

/** A deep central notch can put the center of every rectangular pattern
 * outside the opening. Clip a regular lattice to the actual plate and
 * keep the largest complete set, with no cell crossing the perimeter. */
function clippedGrid(
  outline: IPodProfile['outline'],
  n: number,
  centerRows = false,
): IPodWell[] {
  const { left, bottom, width, height } = podBounds(outline);
  let best: IPodWell[] = [];
  const limit = Math.ceil(Math.sqrt(n) * 4);
  for (let divisions = 1; divisions <= limit; divisions++) {
    const pitch = Math.max(width, height) / divisions;
    if (best.length && pitch * 0.49 <= best[0].radius) break;
    const columns = Math.ceil(width / pitch),
      rows = Math.ceil(height / pitch);
    if (columns * rows < n) continue;
    const grid: IPodWell[] = [];
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const x = left + width / 2 + (i - (columns - 1) / 2) * pitch;
        const z = bottom + height / 2 + (j - (rows - 1) / 2) * pitch;
        // For a measured bank, rank by clearance before limiting the
        // pitch. Equal-radius ties would favor the first columns.
        const margin = rimClearance(outline, x, z);
        const radius =
          (centerRows ? margin : Math.min(pitch / 2, margin)) * 0.98;
        if (radius > (best[0]?.radius ?? 0)) grid.push({ x, z, radius });
      }
    if (grid.length < n) continue;
    grid.sort((a, b) => b.radius - a.radius);
    const radius = Math.min(grid[n - 1].radius, pitch * 0.49);
    best = grid.slice(0, n).map((p) => ({ ...p, radius }));
  }
  return best;
}

/** The long edge of a shield over a staggered bank can run diagonally
 * across the printed rows. Preserve their direction for both larger and
 * smaller replacements when the pairs establish one clear axis in the
 * seat frame. A single opening has no row direction. */
function shieldRows(
  { wells, outline, shieldClearance }: IPodProfile,
  n: number,
  style: ModuleStyle,
  region: BodyRegion,
) {
  if (!shieldClearance || !wells || n < 2 || n === wells.length) return;
  // On a shielded 2-3-2 drum the bracket reaches inside the casing.
  // Keep a five-across replacement inside the original middle mouths
  // instead of using the full width, including the bracket, as its pitch.
  if (wells.length === 7 && n === 5) {
    const { width, height, bottom } = podBounds(outline);
    const z = bottom + height / 2;
    const middle = wells.filter((w) => Math.abs(z - w.z) < w.radius);
    if (
      middle.length === 3 &&
      wells.filter((w) => w.z - w.radius >= z).length === 2 &&
      podFaceGrid(style, region, width, height).columns === n
    ) {
      const left = Math.min(...middle.map((w) => w.x - w.radius));
      const right = Math.max(...middle.map((w) => w.x + w.radius));
      const pitch = (right - left) / n;
      const line = Array.from({ length: n }, (_, i) => ({
        x: left + (i + 0.5) * pitch,
        z,
        radius: pitch / 2,
      }));
      if (line.every((w) => rimClearance(outline, w.x, z) >= w.radius))
        return fitCells({ outline, wells: line }, style, region);
    }
  }
  const rows = new Map<number, number[]>();
  for (const [i, a] of wells.entries())
    for (let j = 0; j < i; j++) {
      const dx = a.x - wells[j].x,
        dz = a.z - wells[j].z;
      if (Math.abs(dz) > Math.abs(dx)) continue;
      const angle = Math.atan(dz / dx),
        key = bearing(angle);
      const group = rows.get(key);
      if (group) group.push(angle);
      else rows.set(key, [angle]);
    }
  // Require at least one pair per mouth across the bank and more than
  // twice the support of the next axis. Hexagonal ties keep the old grid.
  const [best, next] = [...rows.values()].sort((a, b) => b.length - a.length);
  if (
    !best ||
    best === rows.get(0) ||
    best.length < wells.length ||
    best.length <= 2 * (next?.length ?? 0)
  )
    return;
  const angle = best.reduce((sum, a) => sum + a, 0) / best.length;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  // A single line gives no evidence of how another row should sit.
  const heights = wells.map(({ x, z }) => z * c - x * s);
  if (
    Math.max(...heights) - Math.min(...heights) <
    2 * Math.min(...wells.map((w) => w.radius))
  )
    return;
  const prescribed = prescribedPodGrid(style, region);
  if (prescribed) {
    // Use a complete printed row when it meets the requested layout.
    // Otherwise retain the regular grid, including a leg's vertical column.
    if (prescribed.rows !== 1) return;
    for (const a of wells) {
      const line = wells.filter(
        (b) =>
          a === b ||
          bearing(Math.atan((b.z - a.z) / (b.x - a.x))) === bearing(angle),
      );
      if (line.length === n)
        return fitCells({ outline, wells: line }, style, region);
    }
    return;
  }
  const aligned = clippedGrid(
    outline.map(([x, z]) => [x * c + z * s, z * c - x * s]),
    n,
    true,
  );
  return aligned.map(({ x, z, radius }) => ({
    x: x * c - z * s,
    z: x * s + z * c,
    radius,
  }));
}

/** A forward-drilled plate can have sloping rows in seat coordinates.
 * When a larger insert adds columns, preserve the printed row endpoints
 * instead of trading their spread for a marginally larger diameter. */
function drilledRows(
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
function measuredBank(profile: IPodProfile, n: number) {
  if (profile.wells?.length === n) return profile.wells;
  const rows = separateRows(profile);
  if (rows?.lower.length === n) return rows.lower;
}

/** A deep roof ledge stays behind the extended stock tubes. A flat
 * replacement would put its upper row inside that ledge. Require two
 * shoulders and a full radius of stand-off on every raised mouth. */
function lowerShelf(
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
function balancedCells(
  outline: IPodProfile['outline'],
  cells: readonly IPodWell[],
) {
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
function rampRows(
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

function fitCells(
  profile: IPodProfile,
  style: ModuleStyle,
  region: BodyRegion,
): IPodWell[] {
  const n = launcherOpenings(style);
  const { outline, raisedStyle } = profile;
  if (profile.shieldClearance && n !== profile.wells?.length) {
    const inner = drumGridRim(profile);
    if (inner) return fitCells({ outline: inner }, style, region);
  }
  const wells =
    measuredBank(profile, n) ?? drilledRows(profile, n, style, region);
  if (wells) {
    // Keep the measured centers. Fit a rim between the holes as
    // well as between each outer edge and the surrounding housing.
    let r = Infinity;
    for (const [i, p] of wells.entries()) {
      r = Math.min(r, rimClearance(outline, p.x, p.z), p.radius * 1.25);
      for (let j = 0; j < i; j++)
        r = Math.min(r, Math.hypot(p.x - wells[j].x, p.z - wells[j].z) / 2);
    }
    return wells.map(({ x, z, extension }) => ({
      x,
      z,
      radius: r * 0.98,
      ...(extension && raisedStyle === style ? { extension } : {}),
    }));
  }
  let best: IPodWell[] = [];
  for (const a of axes(outline)) {
    const c = Math.cos(a),
      s = Math.sin(a);
    const xs = outline.map(([x, z]) => x * c + z * s),
      zs = outline.map(([x, z]) => z * c - x * s);
    const width = Math.max(...xs) - Math.min(...xs),
      height = Math.max(...zs) - Math.min(...zs);
    const { columns } = podFaceGrid(style, region, width, height);
    const rows = Math.ceil(n / columns);
    if (a && (columns === 1 || rows === 1)) continue;
    const cx = Math.min(...xs) + width / 2,
      cz = Math.min(...zs) + height / 2;
    // Try the widest grid first. A notched corner can make a smaller
    // pitch preferable even when every center fits in the bounding box.
    const fractions = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4];
    for (const fx of columns === 1 ? [1] : fractions)
      for (const fz of rows === 1 ? [1] : fractions) {
        const dx = (width / columns) * fx,
          dz = (height / rows) * fz;
        let radius = Math.min(dx, dz) * 0.49;
        if (best.length && radius <= best[0].radius) break;
        const cells: IPodWell[] = [];
        for (let i = 0; i < n; i++) {
          const u = cx + ((i % columns) - (columns - 1) / 2) * dx;
          const v = cz + ((rows - 1) / 2 - Math.floor(i / columns)) * dz;
          const x = u * c - v * s,
            z = u * s + v * c;
          radius = Math.min(radius, rimClearance(outline, x, z) * 0.98);
          if (radius <= (best[0]?.radius ?? 0)) break;
          cells.push({ x, z, radius });
        }
        if (cells.length === n) best = cells.map((p) => ({ ...p, radius }));
      }
  }
  if (profile.ramp && !prescribedPodGrid(style, region)) {
    const folded = rampRows(profile, n);
    if (folded && folded[0].radius > (best[0]?.radius ?? 0)) return folded;
  }
  const aligned = shieldRows(profile, n, style, region);
  if (aligned?.length) return aligned;
  // A notch can force an entire rectangular bank into the middle of
  // a flat plate. Prefer regular rows unless a clipped pattern can
  // recover more than twice the open area inside the same housing.
  if (
    best.length &&
    profile.wells &&
    n > profile.wells.length &&
    !prescribedPodGrid(style, region) &&
    !profile.ramp &&
    !profile.boreSlope &&
    !profile.raisedStyle &&
    !profile.centerSeam &&
    !profile.shieldClearance
  ) {
    const clipped = clippedGrid(outline, n, true);
    if (
      clipped.length &&
      clipped[0].radius ** 2 > 2 * best[0].radius ** 2 &&
      (balancedCells(outline, clipped) ||
        hasSinglePodNotch(outline, clipped[0].radius))
    )
      return clipped;
    if (region === BodyRegion.Arm) {
      const arm = armPodRows(profile, n);
      if (arm && arm[0].radius > best[0].radius) return arm;
    }
  }
  return best.length ? best : clippedGrid(outline, n);
}

// The assembler, damage checks and clearance checks reuse the same
// immutable seat. Keep the layout only as long as that seat is live.
interface IFittedCell extends IPodWell {
  readonly maxBoreDepth?: number;
}

interface IProfileLayout {
  readonly plate: IPodProfile;
  readonly cells: readonly IFittedCell[];
}

const layouts = new WeakMap<IPodProfile, Map<string, IProfileLayout>>();

function replacementPlate(
  profile: IPodProfile,
  style: ModuleStyle,
  region: BodyRegion,
): IPodProfile {
  const { bayHeight, wells } = profile;
  if (!bayHeight || !wells || launcherOpenings(style) <= wells.length)
    return profile;
  const { left, right, width, bottom, top, height } = podBounds(
    profile.outline,
  );
  const { columns, openings } = podFaceGrid(style, region, width, bayHeight);
  // Extra rows need more height only until the round cells are width-limited.
  const fitted = Math.min(
    bayHeight,
    (width * Math.ceil(openings / columns)) / columns,
  );
  if (fitted <= height) return profile;
  const extra = (fitted - height) / 2;
  return {
    outline: [
      [left, bottom - extra],
      [right, bottom - extra],
      [right, top + extra],
      [left, top + extra],
    ],
  } as const;
}

export function profileLayout(
  profile: IPodProfile,
  style: ModuleStyle,
  region: BodyRegion,
): IProfileLayout {
  let cache = layouts.get(profile);
  if (!cache) layouts.set(profile, (cache = new Map()));
  const key = region + '/' + style;
  const known = cache.get(key);
  if (known) return known;
  const plate = replacementPlate(profile, style, region);
  const area =
    plate.replacementTopInset && launcherOpenings(style) !== plate.wells?.length
      ? { outline: replacementRim(plate) }
      : plate;
  const shelf = lowerShelf(plate, style);
  const grid = fitCells(shelf ? { outline: shelf } : area, style, region);
  const limits = profile.boreLimits?.find((g) => g.styles.includes(style));
  const cells = limits
    ? grid.map((cell, i) => {
        const depth = limits.depths[i];
        return depth == null ? cell : { ...cell, maxBoreDepth: depth };
      })
    : grid;
  // A relocated grid can have the stock count but different diameters.
  // Keep the backing outline and discard the unmatched bore measurements.
  const fitted = { plate: shelf ? { outline: plate.outline } : plate, cells };
  cache.set(key, fitted);
  return fitted;
}

export function profileCells(
  profile: IPodProfile,
  style: ModuleStyle,
  region: BodyRegion,
): readonly IFittedCell[] {
  return profileLayout(profile, style, region).cells;
}
