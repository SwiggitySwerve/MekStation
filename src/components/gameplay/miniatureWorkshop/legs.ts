import type { Stance } from './recipe';

/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  MechPartMaterial,
  MechPartGroup,
  PartList,
  type Vec3,
} from '../tabletop/mechKitParts';
import { addStrut } from './strut';

const { Armor, Trim, Frame, Weapon } = MechPartMaterial;
const lower = MechPartGroup.Lower;

// Hip height, track, shin thickness, forward stride, knee offset.
// A negative knee offset gives the strider its swept-back hock.
const proportions: Record<
  Stance,
  readonly [number, number, number, number, number]
> = {
  runner: [20, 4.7, 3.7, 4.3, 4.8],
  reverse: [17.8, 6, 4.5, 3, -6.2],
  stride: [17, 5.6, 5, 3.7, 3.1],
  braced: [15, 8, 5.8, 2.2, 4],
  stout: [11.5, 6.8, 6.5, 1.8, 2.3],
  pillar: [19, 6.7, 6.8, 2, 2.8],
  winged: [17.8, 5, 4.7, 3.6, 3.5],
  tripod: [16, 8, 5.8, 0, 3.5],
  spider: [8, 14, 3.6, 0, 3.5],
  prowler: [10.5, 9.5, 4.3, 0, 3.7],
  carrier: [13.5, 9, 5.8, 0, 2.5],
  treads: [9.5, 10, 5.4, 0, 1.5],
};

export function addLegs(list: PartList, stance: Stance): number {
  const [hip, track, width, stride, bend] = proportions[stance];
  const leg = (
    id: string,
    footX: number,
    footY: number,
    hipX: number,
    hipY: number,
    kneeY: number,
  ) => {
    const tread = stance === 'treads';
    const knee: Vec3 = [(footX + hipX) * 0.5, kneeY, hip * 0.54 + 0.5];
    const toe = stance === 'reverse' ? 3 : 1.2;
    list
      .add(
        'foot-' + id,
        tread ? Weapon : Frame,
        lower,
        [footX, footY + toe, 1.6],
        [width + 1.8, tread ? 11 : width + 3.6, 3.2],
        0.9,
      )
      .add(
        'toe-' + id,
        tread ? Frame : Trim,
        lower,
        [footX, footY + toe + 1.1, 3.1],
        [width + 0.6, tread ? 8 : width + 0.3, 1.55],
        0.6,
      );
    addStrut(
      list,
      'shin-' + id,
      [footX, footY, 2.8],
      knee,
      width,
      width * 1.12,
      Armor,
      lower,
    );
    addStrut(
      list,
      'thigh-' + id,
      knee,
      [hipX, hipY, hip],
      width * 0.87,
      width,
      Frame,
      lower,
    );
    list.add(
      'joint-' + id,
      Frame,
      lower,
      knee,
      [width + 0.85, width + 0.5, width * 0.72],
      width * 0.19,
    );
    if (tread) {
      for (const t of [-1, 0, 1]) {
        list.add(
          'track-' + id + t,
          Armor,
          lower,
          [
            footX + Math.sign(footX) * (width * 0.5 + 0.9),
            footY + toe + 3 * t,
            1.7,
          ],
          [0.7, 2.4, 2.45],
          0.3,
        );
      }
    } else if (stance === 'reverse') {
      list.add(
        'heel-' + id,
        Trim,
        lower,
        [knee[0], kneeY - 2, knee[2] + 0.5],
        [width * 0.83, 4, 4],
        0.65,
        24,
      );
    } else if (stance === 'braced' || stance === 'pillar') {
      list.add(
        'knee-guard-' + id,
        Trim,
        lower,
        [knee[0], kneeY + width * 0.42, knee[2]],
        [width, 2.4, width],
        0.8,
        -8,
      );
    }
  };
  const quad =
    stance === 'spider' ||
    stance === 'prowler' ||
    stance === 'carrier' ||
    stance === 'treads';
  if (quad) {
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        const f = y * (stance === 'spider' ? 13 : 9.5) + x * 0.6;
        leg(
          (x < 0 ? 'l' : 'r') + (y < 0 ? 'b' : 'f'),
          x * track,
          f,
          x * 6,
          y * 6.5,
          f + y * bend,
        );
      }
    }
    list.add('pelvis', Frame, lower, [0, 0, hip], [15, 18, 4.5], 1.8);
  } else {
    const tripod = stance === 'tripod';
    for (const x of [-1, 1]) {
      const y = tripod ? 5 : -x * stride;
      leg(
        x < 0 ? 'l' : 'r',
        x * track,
        y,
        x * Math.min(6, track),
        tripod ? 2 : 0,
        y * 0.52 + bend,
      );
    }
    if (tripod) leg('rear', 0, -10, 0, -3, -9);
    list
      .add(
        'pelvis',
        Frame,
        lower,
        [0, 0, hip],
        [Math.min(track, 6) * 2 + 4, tripod ? 11 : 8, 4.7],
        1.5,
      )
      .add('belt', Trim, lower, [0, 3.1, hip + 0.6], [8, 3, 3.3], 0.75);
  }
  return hip;
}
