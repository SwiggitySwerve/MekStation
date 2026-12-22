/**
 * Test a replacement pose against every affected design. A change must
 * remove at least one problem without creating another on any loadout.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { getLocationsForConfig } from '@/types/construction/mechConfigHelpers';

import { galleryFacings } from './seats';

export type Loadout = readonly IMiniatureMount[];
export type GalleryTable = Omit<IChassisHardpointTable, 'hardpoints'> & {
  readonly hardpoints: readonly ISeatHardpoint[];
};
export type CheckLoadout = (rows: Loadout, table: GalleryTable) => string[];
export interface ISeatFit {
  readonly table: GalleryTable;
  readonly issues: string[][];
  readonly moved: string[];
}

const EXERCISE_ID = 'probe-';

/** Whether a row is the exercise loadout or a custom cut of it, so that its
 * guns are not a stock variant's. */
export function isExerciseLoadout(row: Loadout): boolean {
  return row.some((mount) => mount.instanceId.startsWith(EXERCISE_ID));
}

/** All locations at once is a geometry stress case, not a legal build. */
export function exerciseLoadout(
  configuration: MechConfiguration,
  rearLocations?: readonly L[],
): IMiniatureMount[] {
  return getLocationsForConfig(configuration).flatMap((location) =>
    galleryFacings(location, rearLocations).map((isRearMounted) => {
      const name = isRearMounted ? 'Medium Laser' : probeWeapon(location);
      return {
        location,
        isRearMounted,
        name,
        equipmentId: name,
        instanceId:
          EXERCISE_ID + location + (isRearMounted ? '-rear' : '-front'),
      };
    }),
  );
}

function probeWeapon(location: L): string {
  switch (location) {
    case L.HEAD:
      return 'Small Laser';
    case L.LEFT_TORSO:
      return 'LRM 10';
    case L.RIGHT_TORSO:
      return 'PPC';
    case L.LEFT_ARM:
      return 'Large Laser';
    case L.RIGHT_ARM:
      return 'Flamer';
    case L.LEFT_LEG:
    case L.FRONT_LEFT_LEG:
      return 'SRM 2';
    default:
      return 'Medium Laser';
  }
}

/** Diagnostics identify hardware as seat-id[index], seat-id@step or a
 * pair of those. Exact matching avoids changing the wrong limb. */
export function mentions(issues: readonly string[], seat: string): boolean {
  return issues.some((issue) => issue.split(/[:[\]@/]/).includes(seat));
}

export function noNewIssues(
  previous: readonly string[],
  observed: readonly string[],
): boolean {
  return observed.every((issue) => previous.includes(issue));
}

/** A measured opening or bearing block belongs to its original patch.
 * A generic replacement could remove it or carry it onto unrelated armor. */
export function movableSeats(table: GalleryTable): ISeatHardpoint[] {
  return table.hardpoints.filter(
    (s) => !s.podFace && !s.emptyCover && !s.saddle && !s.barrelFit,
  );
}

/** Try exactly one move without mutating a prior fit. An unrelated
 * loadout cannot use the changed seat. Every affected one must be
 * at least as good as it was after the last accepted replacement. */
export function trySeat(
  fit: ISeatFit,
  loadouts: readonly Loadout[],
  check: CheckLoadout,
  seat: ISeatHardpoint,
  replacement: ISeatHardpoint,
): ISeatFit | undefined {
  if (
    seat.id !== replacement.id ||
    seat.location !== replacement.location ||
    seat.facing !== replacement.facing ||
    seat.group !== replacement.group
  )
    return;
  const { table, issues, moved } = fit;
  const trial = {
    ...table,
    hardpoints: table.hardpoints.map((h) =>
      h.id === seat.id ? replacement : h,
    ),
  };
  const next = issues.slice();
  for (const [i, rows] of loadouts.entries()) {
    if (
      !replacement.emptyCover &&
      !rows.some((row) => row.location === seat.location)
    )
      continue;
    const observed = check(rows, trial);
    if (!noNewIssues(issues[i], observed)) return;
    next[i] = observed;
  }
  return {
    table: trial,
    issues: next,
    moved: moved.includes(seat.id) ? moved : [...moved, seat.id],
  };
}

export function refineSeats(
  initial: GalleryTable,
  loadouts: readonly Loadout[],
  check: CheckLoadout,
  alternatives: (
    placed: readonly ISeatHardpoint[],
    id: string,
  ) => readonly ISeatHardpoint[],
): ISeatFit {
  let fit: ISeatFit = {
    table: initial,
    issues: loadouts.map((rows) => check(rows, initial)),
    moved: [],
  };
  for (const seat of movableSeats(initial)) {
    if (!fit.issues.some((row) => mentions(row, seat.id))) continue;
    for (const replacement of alternatives(fit.table.hardpoints, seat.id)) {
      const trial = trySeat(fit, loadouts, check, seat, replacement);
      if (
        !trial ||
        !trial.issues.some((row, i) => row.length < fit.issues[i].length)
      )
        continue;
      fit = trial;
      if (!fit.issues.some((row) => mentions(row, seat.id))) break;
    }
  }
  return fit;
}
