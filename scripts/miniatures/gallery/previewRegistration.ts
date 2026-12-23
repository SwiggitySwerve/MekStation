/**
 * A simplified plate can leave no board contact close enough to the
 * studio anchor. Look for one neighboring ray supported by both meshes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  HardpointFacing,
  hardpointTableErrors,
  isPrimarySeat,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { measureLevel } from './measure';
import type { IGalleryGeometry } from './types';

import {
  exerciseLoadout,
  movableSeats,
  noNewIssues,
  type Loadout,
} from './refine';
import { detailComparison } from './registration';
import { seatScene } from './seatProjection';
import { distance, makeSeat, patches, seatContact } from './seats';
import { createGalleryVerifier } from './verify';

type Measured = Awaited<ReturnType<typeof measureLevel>>;

/** A plain forward seat on the center torso or a shin. Its contact is
 * searched here, on both meshes. */
export function isPreviewPose(seat: ISeatHardpoint): boolean {
  return (
    isPrimarySeat(seat) &&
    !!seat.customOnly &&
    !seat.weaponLayouts &&
    !seat.allowed &&
    seat.group === G.Lower &&
    seat.facing === HardpointFacing.FRONT &&
    seat.anchor.rest.forward[1] === 1 &&
    seat.anchor.rest.up[2] === 1 &&
    (seat.section === S.CENTER_TORSO ||
      seat.section === S.LEFT_SHIN ||
      seat.section === S.RIGHT_SHIN)
  );
}

/** Only an unused generic preview is eligible. Never move a stock or
 * displayed weapon, a measured socket or a physical grip. */
function preview(
  { record: r, grip, artistStock }: Measured,
  id: string,
  loadouts: readonly Loadout[],
) {
  const seat = movableSeats(r.table).find((s) => s.id === id);
  if (
    !seat ||
    !isPreviewPose(seat) ||
    r.moved.includes(id) ||
    r.observedTool ||
    r.secondTool ||
    r.alternateTools?.length ||
    grip?.key !== r.heldTool?.instanceId ||
    (r.heldTool &&
      (seat.section === S.CENTER_TORSO ||
        !grip ||
        !(grip.continuousGap > 0) ||
        (r.stockPieces?.length && !artistStock))) ||
    r.stockPlacements.some((p) => p.hardpointId === id) ||
    r.removals.some((p) => p.location === seat.location && !p.rear) ||
    [...loadouts, r.customLoadout].some((row) =>
      row.some(
        (p) =>
          p.location === seat.location &&
          !p.isRearMounted &&
          weaponModuleStyle(p),
      ),
    )
  )
    return;
  return seat;
}

function contacts(
  { surfaces, record }: Measured,
  geometry: IGalleryGeometry,
  seat: ISeatHardpoint,
  reference = seat,
) {
  const { table, removals } = record;
  const scene = seatScene(surfaces, geometry, table.sectionCuts ?? []);
  if (!scene) return;
  const at = seatContact(reference),
    rest = seat.anchor.rest;
  // Use the same ordering and spacing as the original projection.
  const previous = table.hardpoints.slice(0, table.hardpoints.indexOf(seat));
  return (fine: boolean) => {
    const view = scene.along(rest, fine);
    return [
      ...patches(view, scene, seat.location, removals, previous, seat),
    ].flatMap((p) => {
      if (
        p.sample.section !== seat.section ||
        p.sample.group !== seat.group ||
        p.scale !== rest.scale ||
        distance(p.sample.at, at) > rest.scale
      )
        return [];
      return [{ ...seat, anchor: makeSeat(p, seat.id).anchor }];
    });
  };
}

function checked(
  data: Measured,
  level: MountLevel,
  seat: ISeatHardpoint,
  rows: readonly Loadout[],
  tonnage: number,
) {
  const { record, surfaces, stockIssues } = data;
  const table = {
    ...record.table,
    hardpoints: record.table.hardpoints.map((s) =>
      s.id === seat.id ? seat : s,
    ),
  };
  if (hardpointTableErrors(table).length) return;
  const check = createGalleryVerifier(surfaces, table, level, tonnage);
  const known = [record.probeIssues, record.customIssues, ...stockIssues];
  if (
    !isDeepStrictEqual(
      rows.map((row) => check.checkLoadout(row)),
      known,
    ) ||
    !isDeepStrictEqual(check.checkSections(), record.sectionIssues)
  )
    return;
  // A carried tool can sweep into leg hardware during a torso twist.
  // Repeat the checks on the actual recovered weapon and held meshes.
  if (data.grip) {
    const armed = createGalleryVerifier(
      surfaces,
      table,
      level,
      tonnage,
      data.artistStock?.hardware,
      data.grip,
    );
    // The tool may add no problem to those the unarmed mech already has.
    if (
      rows.some((row, i) => !noNewIssues(known[i], armed.checkLoadout(row))) ||
      !noNewIssues(record.sectionIssues, armed.checkSections())
    )
      return;
  }
  return record.table.hardpoints.includes(seat)
    ? record
    : { ...record, table, moved: [...record.moved, seat.id] };
}

export function registerPreviewContacts(
  geometry: IGalleryGeometry,
  loadouts: readonly Loadout[],
  high: Measured,
  low: Measured,
  tonnage: number,
): {
  readonly levels: Record<MountLevel, Measured['record']>;
  readonly details: ReturnType<typeof detailComparison>;
} {
  const studio = high.record,
    board = low.record;
  const details = detailComparison(
    studio.table.hardpoints,
    board.table.hardpoints,
  );
  const original = { levels: { studio, board }, details };
  const failures = details.filter((d) => d.issue);
  if (failures.length !== 1) return original;
  const [{ id, directionChanged, sizeChanged, scaleRatio }] = failures;
  if (directionChanged || sizeChanged || scaleRatio !== 1) return original;
  const a = preview(high, id, loadouts),
    b = preview(low, id, loadouts);
  if (!a || !b || a.section !== b.section || a.location !== b.location)
    return original;
  if (high.grip?.key !== low.grip?.key) return original;
  // Keep a tool-equipped board pose fixed. Only reproject that same
  // armor ray onto the studio shin, preserving pitch, roll and footprint.
  const left = contacts(high, geometry, a, high.grip ? b : a),
    right = high.grip ? () => [b] : contacts(low, geometry, b);
  if (!left || !right) return original;
  const probe = exerciseLoadout(geometry.configuration, geometry.rearLocations);
  for (const fine of [false, true]) {
    const targets = right(fine);
    for (const h of left(fine))
      for (const l of targets) {
        const p = seatContact(h),
          q = seatContact(l);
        // Model height can differ slightly after simplification. Limit lateral
        // and vertical drift to one hundredth of the original module unit.
        if (
          Math.hypot(p[0] - q[0], p[2] - q[2]) > a.anchor.rest.scale / 100 ||
          detailComparison([h], [l])[0].issue
        )
          continue;
        const first = checked(
          high,
          MountLevel.Studio,
          h,
          [probe, studio.customLoadout, ...loadouts],
          tonnage,
        );
        if (!first) continue;
        const second = checked(
          low,
          MountLevel.Board,
          l,
          [probe, board.customLoadout, ...loadouts],
          tonnage,
        );
        if (!second) continue;
        return {
          levels: { studio: first, board: second },
          details: detailComparison(
            first.table.hardpoints,
            second.table.hardpoints,
          ),
        };
      }
  }
  return original;
}
