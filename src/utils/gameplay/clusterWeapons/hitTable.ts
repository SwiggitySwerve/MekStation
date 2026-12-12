/**
 * Cluster Hit Table
 * Standard BattleTech cluster hit table (TotalWarfare/MegaMek canonical).
 *
 * @spec openspec/changes/add-combat-resolution/specs/combat-resolution/spec.md
 */

/**
 * Hits per tabulated rack size for 2d6 rolls 2 through 12, in the layout of
 * pinned MegaMek 48fcb2f6 `Compute.clusterHitsTable` (Compute.java:164-195),
 * which `missilesHit` (:5579-5583) and `calculateClusterHitTableAmount`
 * (:5599-5606) read exactly; see RULES.md.
 */
const HITS_BY_RACK_SIZE: Readonly<Record<number, readonly number[]>> = {
  1: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  2: [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  3: [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3],
  4: [1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4],
  5: [1, 2, 2, 3, 3, 3, 3, 4, 4, 5, 5],
  6: [2, 2, 3, 3, 4, 4, 4, 5, 5, 6, 6],
  7: [2, 2, 3, 4, 4, 4, 4, 6, 6, 7, 7],
  8: [2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 8],
  9: [3, 3, 4, 5, 5, 5, 5, 7, 7, 9, 9],
  10: [3, 3, 4, 6, 6, 6, 6, 8, 8, 10, 10],
  11: [4, 4, 5, 7, 7, 7, 7, 9, 9, 11, 11],
  12: [4, 4, 5, 8, 8, 8, 8, 10, 10, 12, 12],
  13: [4, 4, 5, 8, 8, 8, 8, 11, 11, 13, 13],
  14: [5, 5, 6, 9, 9, 9, 9, 11, 11, 14, 14],
  15: [5, 5, 6, 9, 9, 9, 9, 12, 12, 15, 15],
  16: [5, 5, 7, 10, 10, 10, 10, 13, 13, 16, 16],
  17: [5, 5, 7, 10, 10, 10, 10, 14, 14, 17, 17],
  18: [6, 6, 8, 11, 11, 11, 11, 14, 14, 18, 18],
  19: [6, 6, 8, 11, 11, 11, 11, 15, 15, 19, 19],
  20: [6, 6, 9, 12, 12, 12, 12, 16, 16, 20, 20],
  21: [7, 7, 9, 13, 13, 13, 13, 17, 17, 21, 21],
  22: [7, 7, 9, 14, 14, 14, 14, 18, 18, 22, 22],
  23: [7, 7, 10, 15, 15, 15, 15, 19, 19, 23, 23],
  24: [8, 8, 10, 16, 16, 16, 16, 20, 20, 24, 24],
  25: [8, 8, 10, 16, 16, 16, 16, 21, 21, 25, 25],
  26: [9, 9, 11, 17, 17, 17, 17, 21, 21, 26, 26],
  27: [9, 9, 11, 17, 17, 17, 17, 22, 22, 27, 27],
  28: [9, 9, 11, 17, 17, 17, 17, 23, 23, 28, 28],
  29: [10, 10, 12, 18, 18, 18, 18, 23, 23, 29, 29],
  30: [10, 10, 12, 18, 18, 18, 18, 24, 24, 30, 30],
  40: [12, 12, 18, 24, 24, 24, 24, 32, 32, 40, 40],
};

/**
 * Standard cluster hit table (TotalWarfare/MegaMek canonical).
 * Row = 2d6 roll, columns = integer rack sizes 1 through 30, then 40.
 * Value = number of hits
 */
export const CLUSTER_HIT_TABLE: Readonly<
  Record<number, Readonly<Record<number, number>>>
> = Object.fromEntries(
  Array.from({ length: 11 }, (_, index) => [
    index + 2,
    Object.fromEntries(
      Object.entries(HITS_BY_RACK_SIZE).map(([size, hits]) => [
        Number(size),
        hits[index],
      ]),
    ),
  ]),
);

/**
 * Tabulated cluster sizes, ascending: every integer 1-30, then 40
 * (Compute.java:165-195 at the pin).
 */
export const CLUSTER_SIZES = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
  23, 24, 25, 26, 27, 28, 29, 30, 40,
] as const;
export type ClusterSize = (typeof CLUSTER_SIZES)[number];

/**
 * Largest column an untabulated size may select. MegaMek resolves an untabulated
 * size above 20 by splitting it across two cluster rolls (Compute.java:5584-5594),
 * and `calculateClusterHitTableAmount` returns 0 for it (Compute.java:5599-5606).
 * Neither fits a single-roll lookup, so untabulated sizes keep the column they
 * used before the 21-30 and 40 rows existed.
 */
const UNTABULATED_COLUMN_CAP: ClusterSize = 20;

/**
 * Columns the gameplay fallback rounds an untabulated size up to; anything
 * above the last one (and NaN) uses the cap.
 */
const LEGACY_CEILING_COLUMNS: readonly ClusterSize[] = [
  2,
  3,
  4,
  5,
  6,
  7,
  8,
  9,
  10,
  12,
  15,
  UNTABULATED_COLUMN_CAP,
];

function exactClusterSize(size: number): ClusterSize | undefined {
  return CLUSTER_SIZES.find((candidate) => candidate === size);
}

/** MegaMek 48fcb2f64 Compute.java:5584-5594. Each part gets its own roll. */
export function clusterParts(size: number): readonly ClusterSize[] {
  if (!Number.isSafeInteger(size) || size < 1)
    return [getNearestClusterSize(size)];
  const parts: ClusterSize[] = [];
  let remaining = size;
  for (let i = CLUSTER_SIZES.length - 1; i >= 0 && remaining > 0; i--) {
    const column = CLUSTER_SIZES[i];
    while (remaining >= column) {
      parts.push(column);
      remaining -= column;
    }
  }
  return parts;
}

/** Keep the rolls so AMS reuses them and consumes ammunition only once. */
export function rollClusterParts(
  size: number,
  roll: (index: number) => number,
): { column: ClusterSize; roll: number }[] {
  return clusterParts(size).map((column, index) => ({
    column,
    roll: roll(index),
  }));
}

export function countClusterHits(
  parts: ReturnType<typeof rollClusterParts>,
  modifier = 0,
): number {
  return parts.reduce(
    (total, part) =>
      total + lookupClusterHits(part.roll + modifier, part.column),
    0,
  );
}

/**
 * Resolve an exact tabulated integer rack; retain the legacy upward fallback
 * for untabulated values, including fractional, nonpositive and large sizes.
 */
export function getNearestClusterSize(size: number): ClusterSize {
  const exactSize = exactClusterSize(size);
  if (exactSize !== undefined) return exactSize;

  // Compatibility fallback: adding columns does not reroute untabulated sizes.
  return (
    LEGACY_CEILING_COLUMNS.find((column) => size <= column) ??
    UNTABULATED_COLUMN_CAP
  );
}

/**
 * Validation lookup (`DamageSystem.getClusterHits`): a roll outside the table
 * yields 0. A tabulated size reads its own column; otherwise the column is the
 * largest one not above `missileCount` and not above the cap, or the smallest
 * column when every column is above it (including NaN).
 */
export function lookupClusterHitsFloor(
  roll: number,
  missileCount: number,
): number {
  const row = CLUSTER_HIT_TABLE[roll];
  if (!row) return 0;

  const exactSize = exactClusterSize(missileCount);
  if (exactSize !== undefined) return row[exactSize] ?? 0;

  let column: ClusterSize = CLUSTER_SIZES[0];
  for (const candidate of CLUSTER_SIZES) {
    if (candidate > UNTABULATED_COLUMN_CAP) break;
    if (candidate <= missileCount) column = candidate;
    else break;
  }
  return row[column] ?? 0;
}

/**
 * Gameplay lookup: rolls outside 2-12 clamp to the nearest end, and the column
 * comes from `getNearestClusterSize`.
 */
export function lookupClusterHits(roll: number, clusterSize: number): number {
  const tableRow = CLUSTER_HIT_TABLE[Math.max(2, Math.min(12, roll))];
  if (!tableRow) return 0;

  const nearestSize = getNearestClusterSize(clusterSize);
  return tableRow[nearestSize] ?? 0;
}
