/**
 * Non-stock fittings on a confirmed Victor 9D carrier. Preserve the measured
 * four-well plate and use exposed armor for the auxiliary and paired guns.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { fitShoulderBrackets } from './shoulderBrackets';

import { measuredSeat } from './registration';
import { seatScene } from './seatProjection';
import {
  distance,
  makeSeat,
  patches,
  seatContact,
  type IChoice,
} from './seats';

export interface IVictorSeats {
  readonly companion: boolean;
  readonly shins: boolean;
}

type Input = Parameters<typeof fitShoulderBrackets>[0];

export function fitVictorSeats(
  { seats, reference, geometry, cuts, surfaces }: Input,
  requests: IVictorSeats,
): readonly ISeatHardpoint[] {
  if (!requests.companion && !requests.shins) return seats;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return seats;
  const front = scene.view(false);
  const result = seats.slice();
  const only = (location: L) => {
    const local = seats.filter(
      (s) => s.location === location && s.facing === HardpointFacing.FRONT,
    );
    if (local.length === 1) return local[0];
  };
  const choose = (
    mount: ISeatHardpoint,
    id: string,
    accepts: (choice: IChoice) => boolean,
  ) => {
    // Project against the original studio patch. The points file moves the
    // finished board seat onto its own shoulder plate after measurement.
    const source = reference?.find((s) => s.id === id);
    const prior = source && measuredSeat(source);
    if (reference && !prior) return;
    const neighbors = result.filter((s) => s.id !== id);
    let best: IChoice | undefined;
    for (const p of patches(
      front,
      scene,
      mount.location,
      [],
      neighbors,
      prior,
    )) {
      const { group, section, incidence, at } = p.sample;
      if (
        group !== mount.group ||
        section !== mount.section ||
        incidence < 0.7 ||
        (prior && distance(at, seatContact(prior)) > 1 / front.density) ||
        !accepts(p)
      )
        continue;
      if (!best || p.score > best.score) best = p;
    }
    return best;
  };

  const rack = only(L.LEFT_TORSO);
  const face = rack?.podFace;
  if (
    requests.companion &&
    rack?.section === S.LEFT_TORSO &&
    face?.profile?.wells?.length === 4
  ) {
    // Stay on the armor above the hinge. Splitting the printed rack in
    // half would shrink all four apertures to make room for the gun.
    const [x, , z] = seatContact(rack);
    const height = face.height * rack.anchor.rest.scale;
    const id = rack.id + '-2';
    const extra = choose(
      rack,
      id,
      ({ sample: { at }, scale }) =>
        Math.abs(at[0] - x) < height / 2 &&
        at[2] - z > height &&
        at[2] - z < 2 * height &&
        scale > rack.anchor.rest.scale / 2,
    );
    if (extra) result.push(makeSeat(extra, id));
  }

  const left = only(L.LEFT_LEG),
    right = only(L.RIGHT_LEG);
  if (
    requests.shins &&
    left?.section === S.LEFT_SHIN &&
    right?.section === S.RIGHT_SHIN &&
    [left, right].every(
      (s) =>
        s.customOnly &&
        !s.podFace &&
        !s.barrelFit &&
        !s.emptyCover &&
        !s.saddle &&
        !s.weaponLayouts,
    )
  ) {
    // Both machine guns are identical. The raised knee hides the smaller
    // inner patch. Require real armor on the forward plate at the height
    // of the opposite gun before matching its scale.
    const [, y, z] = seatContact(left),
      { scale } = left.anchor.rest;
    const supported = choose(
      right,
      right.id,
      ({ sample: { at } }) => at[1] >= y && Math.abs(at[2] - z) < scale,
    );
    if (supported)
      result[result.indexOf(right)] = makeSeat(
        { ...supported, scale },
        right.id,
      );
  }
  return result;
}
