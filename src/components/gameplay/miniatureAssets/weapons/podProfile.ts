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
} from './layout';
import {
  drilledRows,
  measuredBank,
  lowerShelf,
  balancedCells,
  rampRows,
  drumGridRim,
} from './podGridRows';
export { drumGridRim } from './podGridRows';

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
