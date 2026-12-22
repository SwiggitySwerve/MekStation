/**
 * Clearance between neighboring measured barrels on the same armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  assembleCustomMount,
  tiedBores,
} from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  transformByFrame,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MIN_HOUSING_SCALE } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';

import { belowBeltRack } from './beltSeats';
import {
  isExerciseLoadout,
  mentions,
  type GalleryTable,
  type ISeatFit,
  type Loadout,
} from './refine';
import { HEEL_INSET } from './seats';
import { staggeredWaist } from './turnedBaySeats';

function spacing(
  seat: ISeatHardpoint,
  peer: ISeatHardpoint,
  staggered = false,
) {
  const fit = seat.barrelFit;
  const other = peer.barrelFit;
  if (
    !fit ||
    fit.estimated ||
    peer.id === seat.id ||
    !other ||
    other.estimated ||
    peer.group !== seat.group ||
    peer.section !== seat.section ||
    peer.location !== seat.location ||
    peer.facing !== seat.facing
  )
    return;
  const rest = seat.anchor.rest;
  const pose = peer.anchor.rest;
  if (
    Math.hypot(...rest.forward.map((x, k) => x - pose.forward[k])) > 0.04 ||
    Math.hypot(...rest.up.map((x, k) => x - pose.up[k])) > 0.04
  )
    return;
  const inverse = invertFrame(rest);
  const [x, y, z] = applyFrame(inverse, applyFrame(pose, [0, HEEL_INSET, 0]));
  const ratio = pose.scale / rest.scale;
  if (staggered) {
    // Only overlapping exposed intervals can require narrower housings.
    const end = y + ratio * (other.front - HEEL_INSET);
    if (y >= fit.front || end <= HEEL_INSET) return;
  } else if (
    Math.abs(y - HEEL_INSET) >
    0.1 *
      Math.min(fit.width, fit.height, ratio * other.width, ratio * other.height)
  )
    return;
  const horizontal = (2 * Math.abs(x)) / (fit.width + ratio * other.width);
  const vertical = (2 * z) / (fit.height + ratio * other.height);
  return { gap: Math.max(horizontal, Math.abs(vertical)), vertical, inverse };
}

/** Adjacent emitters can share an overlapping cast housing. The separate
 * replacement modules must each fit inside their own transverse interval.
 * Depth and width are both measured in a single gun's local coordinates. */
export function clusterScale(
  seat: ISeatHardpoint,
  others: readonly ISeatHardpoint[],
  seats: readonly ISeatHardpoint[] = [],
): number {
  let scale = 1;
  const staggered = staggeredWaist(seat, seats);
  for (const peer of others) {
    // The underside of an angled launcher crosses the upper insert's
    // heel. Trial the smallest permitted replacement housing, leaving
    // the measured shaft, muzzle and reach unchanged. The caller must
    // recheck the meshes with both the plate and the empty cover.
    if (belowBeltRack(seat, peer, seats)) return MIN_HOUSING_SCALE;
    const pair = spacing(seat, peer, staggered);
    if (pair && pair.gap >= MIN_HOUSING_SCALE)
      scale = Math.min(scale, pair.gap);
  }
  return scale;
}

/** The bore rule swaps guns between a tied pair only when each bore holds
 * one weapon, so list the guns of every stock variant that seats them so. A
 * lone gun or one that shares its bore cannot be swapped, so it keeps its
 * size. Other seats list none.
 * The fit covers only stock pairs, seated by known tonnage. As before, a
 * custom Gauss Rifle with Medium Laser on the JagerMech arm still collides,
 * and so does its Light AC/2 when it sits below an AC/5. */
function swappableGuns(
  table: GalleryTable,
  seat: ISeatHardpoint,
  loadouts: readonly Loadout[],
  level: MountLevel,
): ModuleStyle[] {
  const bores = tiedBores(
    customMountSeats(table).filter(
      (s) => s.location === seat.location && s.facing === seat.facing,
    ),
  );
  if (!bores?.some((s) => s.id === seat.id)) return [];
  return loadouts
    .filter((loadout) => !isExerciseLoadout(loadout))
    .flatMap((loadout) => {
      const { placements } = assembleCustomMount({
        assetId: table.chassisId,
        level,
        table,
        bodySurfaces: [],
        loadout,
      });
      const swappable = bores.every(
        (s) => placements.filter((p) => p.hardpointId === s.id).length === 1,
      );
      return swappable ? placements : [];
    })
    .filter(
      (p) =>
        bores.some((s) => s.id === p.hardpointId) && !isLauncherStyle(p.style),
    )
    .map((p) => p.style);
}

/** A replacement can have a raised sight or thicker upper receiver.
 * If the nominal bores already clear, use the actual replacement vertices
 * in the lower gun's frame. Narrow only guns that reach the upper one, and
 * keep the upper gun unchanged. */
export function raisedHousingChanges(
  fit: ISeatFit,
  loadouts: readonly Loadout[],
  level: MountLevel,
): Map<ISeatHardpoint, ISeatHardpoint> {
  const changes = new Map<ISeatHardpoint, ISeatHardpoint>();
  for (const [i, issues] of fit.issues.entries()) {
    let hardware: ReturnType<typeof assembleCustomMount> | undefined;
    for (const issue of issues) {
      if (!issue.startsWith('collision:')) continue;
      const pair = fit.table.hardpoints.filter((s) => mentions([issue], s.id));
      if (pair.length !== 2) continue;
      const [a, b] = pair;
      const distance = spacing(a, b);
      if (!distance || Math.abs(distance.vertical) < 1) continue;
      const [lower, upper] = distance.vertical > 0 ? [a, b] : [b, a];
      const barrel = lower.barrelFit!;
      if (barrel.housingScale || upper.barrelFit?.housingScale) continue;
      hardware ??= assembleCustomMount({
        assetId: fit.table.chassisId,
        level,
        table: fit.table,
        bodySurfaces: [],
        loadout: loadouts[i],
      });
      const { placements } = hardware;
      const inverse =
        lower === a ? distance.inverse : invertFrame(lower.anchor.rest);
      const seated = (s: ISeatHardpoint): ModuleStyle | undefined => {
        const guns = placements.filter((p) => p.hardpointId === s.id);
        if (guns.length === 1 && !isLauncherStyle(guns[0].style))
          return guns[0].style;
      };
      const measure = (s: ISeatHardpoint, style: ModuleStyle) => {
        const mesh = seatHardware(s, [style], level).weapons[0];
        const bounds = groupBounds(transformByFrame(mesh, inverse), s.group);
        if (bounds.has) return bounds;
      };
      const own = seated(lower);
      const other = seated(upper);
      const top = other && measure(upper, other);
      if (!own || !top) continue;
      const limit = top.lo[2];
      const { origin, scale } = lower.anchor.rest;
      const guns = [own, ...swappableGuns(fit.table, lower, loadouts, level)];
      for (const style of new Set(guns)) {
        const reach = measure(lower, style)?.hi[2];
        if (reach === undefined) continue;
        if (!(reach > barrel.height / 2 && reach > limit)) continue;
        const margin =
          4 *
          2 ** -23 *
          Math.max(reach, ...origin.map((v) => Math.abs(v) / scale));
        const factor = (limit - margin) / reach;
        if (factor < MIN_HOUSING_SCALE) continue;
        const previous = changes.get(lower)?.barrelFit;
        const styles = new Set<ModuleStyle>(previous?.housingStyles);
        styles.add(style);
        changes.set(lower, {
          ...lower,
          barrelFit: {
            ...barrel,
            housingScale: Math.min(previous?.housingScale ?? 1, factor),
            housingStyles: [...styles].sort(),
          },
        });
      }
    }
  }
  return changes;
}
