/**
 * A four-bay carrier can have no separate forearms. Place extra arm
 * weapons on the actual exposed side walls, clear of the torso inserts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { gunBox } from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { Loadout } from './refine';
import type { fitShoulderBrackets } from './shoulderBrackets';

import { seatScene, type ISeatView } from './seatProjection';
import { distance } from './seats';

type Input = Parameters<typeof fitShoulderBrackets>[0];
const sides = [
  [-1, L.LEFT_TORSO, L.LEFT_ARM, S.LEFT_UPPER_ARM],
  [1, L.RIGHT_TORSO, L.RIGHT_ARM, S.RIGHT_UPPER_ARM],
] as const;

// Confirm a single flat side at the center and corners of every foot.
// A narrow edge or the recessed area behind the carrier cannot support it.
function bearing(
  view: ISeatView,
  seat: ISeatHardpoint,
  y: number,
  z: number,
  scale: number,
) {
  const wall = view.visible.get(seat.location);
  if (!wall) return;
  const points: number[] = [];
  for (const dy of [-0.8, 0, 0.8])
    for (const dz of [-0.8, 0, 0.8]) {
      const hit = wall.find(
        ({ at }) =>
          Math.abs(at[1] - y - dy * scale) <= 0.5 / view.density &&
          Math.abs(at[2] - z - dz * scale) <= 0.5 / view.density,
      );
      if (!hit || hit.section !== seat.section || hit.incidence < 0.98) return;
      points.push(hit.at[0]);
    }
  if (Math.max(...points) - Math.min(...points) < 0.01 * scale)
    return points[4];
}

/** The launcher styles of a loadout with three front racks on each arm. */
function tripleRacks(loadout: Loadout): readonly ModuleStyle[] {
  const styles = sides.flatMap(([, , location]) => {
    const arm = loadout.filter((m) => m.location === location);
    if (arm.length !== 3) return [];
    return arm.flatMap((m) => {
      const style = weaponModuleStyle(m);
      return m.isRearMounted === false && style && isLauncherStyle(style)
        ? [style]
        : [];
    });
  });
  return styles.length === 6 ? styles : [];
}

export function fitBaySideRails(
  input: Input,
  loadouts: readonly Loadout[],
  sizing: IGunSizing,
): readonly ISeatHardpoint[] {
  const { paired, geometry, cuts, seats, surfaces, reference } = input;
  const racks = loadouts
    .flatMap(tripleRacks)
    .map((style) => gunBox(style, sizing));
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    geometry.sections.includes(S.LEFT_FOREARM) ||
    geometry.sections.includes(S.RIGHT_FOREARM) ||
    paired.length !== 4 ||
    paired.some(
      (r) =>
        r.kind !== 'shell' ||
        r.rear ||
        !r.face?.wells ||
        r.face.wells.length !== r.openings ||
        distance(r.face.frame.forward, [0, 1, 0]) > 0.001 ||
        distance(r.face.frame.up, [0, 0, 1]) > 0.001,
    ) ||
    !racks.length
  )
    return seats;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return seats;
  const result = seats.slice();
  const half = Math.max(...racks.map((r) => r.width)) / 2;
  const tallest = Math.max(...racks.map((r) => r.height));
  for (const [sign, torso, location, section] of sides) {
    const pair = paired
      .filter((r) => r.location === torso)
      .sort((a, b) => sign * (a.center[0] - b.center[0]));
    const [inner, outer] = pair;
    if (
      pair.length !== 2 ||
      inner.openings !== 15 ||
      outer.openings !== 10 ||
      Math.abs(inner.height - outer.height) > outer.height * 0.01 ||
      Math.abs(inner.center[2] - outer.center[2]) > outer.height * 0.01
    )
      return seats;
    const local = seats.filter((s) => s.location === location);
    const [seat] = local;
    if (
      local.length !== 1 ||
      seat.section !== section ||
      seat.group !== G.Upper ||
      seat.facing !== HardpointFacing.FRONT ||
      !seat.customOnly ||
      seat.saddle ||
      seat.emptyCover ||
      seat.barrelFit ||
      seat.podFace ||
      seat.weaponLayouts
    )
      return seats;
    // The hardware is a twelfth of the neighboring cassette's height per
    // unit. An eighth of a unit parts a rack from the wall and the next rack.
    // The saddles bear a third of that height apart. Taller racks stand
    // farther apart than their saddles.
    const scale = outer.height / 12,
      gap = scale / 8;
    const step = outer.height / 3,
      pitch = Math.max(step, tallest + gap);
    // The saddle reaches 0.4 unit inside the measured armor.
    const reach = (half + gap) / scale + 0.4;
    const y = outer.center[1] - 0.6 * outer.width;
    const side = scene.view(false, (sign * Math.PI) / 2);
    // Use the middle mount first so a single replacement stays centered.
    for (const [i, row] of [0, 1, -1].entries()) {
      const z = outer.center[2] + row * pitch;
      const foot = outer.center[2] + row * step;
      const wall = bearing(side, seat, y, foot, scale);
      if (
        wall === undefined ||
        sign * (wall - outer.center[0]) <= outer.width / 2
      )
        return seats;
      const id = i ? seat.id + '-' + (i + 1) : seat.id;
      const rail: ISeatHardpoint = {
        ...seat,
        id,
        anchor: {
          ...seat.anchor,
          seatId: id,
          rest: {
            origin: [wall + sign * (half + gap), y - 1.75 * scale, z],
            forward: [0, 1, 0],
            up: [0, 0, 1],
            scale,
          },
        },
        saddle: {
          center: [-sign * (reach - 0.9), 1.75, (foot - z) / scale],
          size: [1.8, 2, 1.8],
        },
      };
      const prior = reference?.find((s) => s.id === id);
      if (
        reference &&
        (!prior?.saddle ||
          distance(prior.anchor.rest.origin, rail.anchor.rest.origin) >
            scale / 4)
      )
        return seats;
      if (i) result.push(rail);
      else result[seats.indexOf(seat)] = rail;
    }
  }
  return result;
}
