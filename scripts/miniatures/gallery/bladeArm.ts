/**
 * Fit the unlabelled sword pose. Keep the original wrist and blade
 * landmarks even when the pair of sealed shafts has been removed.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { rackShape } from '@/components/gameplay/miniatureAssets/weapons/racks';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { IBladeTower } from './bladeSleeve';
import type { IRemoval } from './types';

import { barrelAxesAgree } from './barrels';
import { bladeLoadout, bladePose } from './bladePrint';
import { fitBlankPanel } from './blankPanel';
import { joinedFlank } from './cutsGunHousing';
import { makeSeat, seatContact } from './seats';
import { galleryBounds } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Seats = readonly ISeatHardpoint[];
type Cuts = readonly ISectionCut[];

function front(seats: Seats, location: L) {
  const matches = seats.filter(
    (s) => s.location === location && s.facing === HardpointFacing.FRONT,
  );
  if (matches.length === 1 && matches[0].group === G.Upper) return matches[0];
}

function corroborate(
  observed: IBarrelAxis,
  location: L,
  reference: Seats | undefined,
  paired: readonly IRemoval[],
) {
  if (paired.length) {
    const root = paired.find((r) => r.location === location);
    if (
      !root?.supportAxis ||
      root.kind !== 'trim' ||
      root.rear ||
      !barrelAxesAgree(root.supportAxis, {
        ...observed,
        reach: root.supportAxis.reach,
      })
    )
      return;
    observed = root.supportAxis;
  }
  if (!reference) return observed;
  const arm = front(reference, location);
  if (!arm?.barrelFit?.estimated) return;
  const { scale } = arm.anchor.rest;
  const studio: IBarrelAxis = {
    width: arm.barrelFit.width * scale,
    height: arm.barrelFit.height * scale,
    reach: (arm.barrelFit.front - HEEL_INSET) * scale,
    frame: {
      ...arm.anchor.rest,
      origin: paired.length
        ? applyFrame(arm.anchor.rest, [0, arm.barrelFit.front, 0])
        : seatContact(arm),
      scale: 1,
    },
  };
  if (barrelAxesAgree(studio, observed)) return studio;
}

function emitter(arm: ISeatHardpoint, sleeve: IBarrelAxis): ISeatHardpoint {
  const { origin, forward, up } = sleeve.frame;
  const { scale } = arm.anchor.rest;
  const gun = makeSeat(
    {
      score: 0,
      scale,
      forward,
      up,
      sample: { ...arm, at: origin, pixel: 0, incidence: 1 },
    },
    arm.id,
  );
  return {
    ...gun,
    barrelFit: {
      estimated: true,
      width: sleeve.width / scale,
      height: sleeve.height / scale,
      front: HEEL_INSET + sleeve.reach / scale,
    },
  };
}

function place(
  seats: Seats,
  sleeve: IBarrelAxis,
  tower: IBladeTower,
  trimmed: boolean,
  extended?: IBarrelAxis,
): Seats {
  const arm = front(seats, L.RIGHT_ARM),
    opposite = front(seats, L.LEFT_ARM),
    flank = front(seats, L.LEFT_TORSO);
  const taken = (s: ISeatHardpoint) =>
    (s.barrelFit && !(trimmed && s.barrelFit.estimated)) ||
    s.podFace ||
    s.saddle ||
    s.emptyCover ||
    s.weaponLayouts;
  const contact = (axis: IBarrelAxis) =>
    trimmed
      ? {
          ...axis,
          frame: {
            ...axis.frame,
            origin: applyFrame(axis.frame, [0, -axis.reach, 0]),
          },
        }
      : axis;
  if (
    !arm ||
    !flank ||
    arm.section !== S.RIGHT_FOREARM ||
    flank.section !== S.LEFT_TORSO ||
    [arm, flank].some(taken)
  )
    return seats;
  // The anti-missile system keeps its own shoulder. The recessed panel
  // covers the whole original four-port opening.
  const panel = makeSeat(
    {
      score: 0,
      scale: tower.width / rackShape({ variant: 'lrm', size: 3, rating: 20 }).w,
      forward: [0, 1, 0],
      up: [0, 0, 1],
      sample: { ...flank, at: tower.at, pixel: 0, incidence: 1 },
    },
    flank.id + '-2',
  );
  return [
    ...seats.map((s) => {
      if (s === arm) return emitter(s, contact(sleeve));
      if (
        extended &&
        s === opposite &&
        s.section === S.LEFT_FOREARM &&
        !taken(s)
      )
        return emitter(s, contact(extended));
      return s;
    }),
    fitBlankPanel(panel, tower.width, tower.height, tower.relief),
  ];
}

function single(cuts: Cuts, section: S) {
  const all = cuts.filter((c) => c.section === section);
  if (
    all.length === 1 &&
    all[0].group === G.Upper &&
    all[0].mode === SectionCutMode.CLIP_AND_CAP
  )
    return all[0];
}

/** The forearm and wrist are lateral in this pose. A forward cut through
 * the palm would amputate part of the retained sleeve above the fist. */
function extendedCuts(body: Body, cuts: Cuts, axis: IBarrelAxis) {
  const shoulder = single(cuts, S.LEFT_UPPER_ARM),
    elbow = single(cuts, S.LEFT_FOREARM),
    wrist = single(cuts, S.LEFT_HAND),
    torso = single(cuts, S.LEFT_TORSO);
  if (
    !torso ||
    !shoulder ||
    shoulder.bounds ||
    shoulder.plane.normal[0] !== -1 ||
    !elbow?.clipBounds ||
    elbow.plane.normal[1] !== 1 ||
    !wrist?.clipBounds ||
    wrist.plane.normal[1] !== 1
  )
    return;
  const { upper } = galleryBounds(body);
  const [x, , z] = axis.frame.origin;
  const wristX = x + 3.5 * axis.width;
  const old = shoulder.plane.point[0];
  if (wristX >= old || old * 0.75 <= old || old * 0.75 >= torso.plane.point[0])
    return;
  const arm: ISectionCut = {
    ...shoulder,
    plane: { normal: shoulder.plane.normal, point: [old * 0.75, 0, 0] },
  };
  const fore: ISectionCut = { ...shoulder, section: elbow.section };
  const hand: ISectionCut = {
    ...wrist,
    plane: { normal: shoulder.plane.normal, point: [wristX, 0, 0] },
    bounds: {
      lo: upper.lo,
      hi: [upper.hi[0], upper.hi[1], z - 0.6 * axis.height],
    },
  };
  const check = createSectionGeometryCheck(body);
  const result = cuts.map((c) =>
    c === shoulder ? arm : c === elbow ? fore : c === wrist ? hand : c,
  );
  if (
    [arm, fore, hand].every(
      (cut) => !check(cut).length && joinedFlank(body, [cut], -1),
    ) &&
    [torso, arm, fore].every((cut) => closedCascade(body, result, cut, C.BIPED))
  )
    return result;
}

/** A forward blade can move the nominal wrist out past the hand. Cut
 * across the hanging arm, bounded by the empty space beside the ribs.
 * Require the remaining welded casting to stay connected to the visor. */
function joints(
  body: Body,
  cuts: Cuts,
  tower: IBladeTower,
  sleeve: IBarrelAxis,
  eye: number,
) {
  const one = (section: S) => single(cuts, section);
  const head = one(S.HEAD),
    left = one(S.LEFT_TORSO),
    right = one(S.RIGHT_TORSO),
    arm = one(S.RIGHT_UPPER_ARM),
    fore = one(S.RIGHT_FOREARM);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.plane.normal[2] !== 1 ||
    !left ||
    left.bounds ||
    left.plane.normal[0] !== -1 ||
    left.plane.point[0] >= tower.rim.lo[0] ||
    tower.inner >= head.bounds.lo[0] ||
    !right ||
    right.plane.normal[0] !== 1 ||
    !arm ||
    arm.bounds ||
    arm.plane.normal[0] !== 1 ||
    !fore?.clipBounds ||
    fore.plane.normal[1] !== 1 ||
    fore.plane.point[1] <= sleeve.frame.origin[1]
  )
    return;
  const { lower, upper } = galleryBounds(body);
  const inside =
    right.plane.point[0] + (arm.plane.point[0] - right.plane.point[0]) / 3;
  const waist = lower.hi[2];
  const check = createSectionGeometryCheck(body);
  function descend(cut: ISectionCut, z: number) {
    for (const shift of [0, -0.1, 0.1, -0.2, 0.2]) {
      const trial: ISectionCut = {
        ...cut,
        clipBounds: true,
        plane: { point: [0, 0, z + shift * sleeve.width], normal: [0, 0, -1] },
        bounds: { lo: [inside, upper.lo[1], upper.lo[2]], hi: upper.hi },
      };
      if (!check(trial).length && joinedFlank(body, [trial], 1)) return trial;
    }
  }
  const shoulder = descend(arm, waist + (eye - waist) * 0.45);
  const elbow = descend(fore, waist + sleeve.width);
  if (
    !shoulder ||
    !elbow ||
    shoulder.plane.point[2] <= elbow.plane.point[2] + sleeve.width
  )
    return;
  // Keep the cut inside the clear strip between the tower and head.
  for (let step = 1; step <= 6; step++) {
    const x = tower.inner + (step * tower.width) / 100;
    if (x >= head.bounds.lo[0]) break;
    const torso: ISectionCut = {
      ...left,
      plane: { ...left.plane, point: [x, 0, 0] },
    };
    if (check(torso).length || !joinedFlank(body, [torso], -1)) continue;
    const result = cuts.map((c) =>
      c === left ? torso : c === arm ? shoulder : c === fore ? elbow : c,
    );
    if (
      [torso, shoulder, right].every((c) =>
        closedCascade(body, result, c, C.BIPED),
      )
    )
      return result;
  }
}

export function fitBladeArm(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
  configuration: C,
  stock: readonly IMiniatureMount[],
  reference?: Seats,
  original: Body = body,
): { cuts: Cuts; place(seats: Seats): Seats } | undefined {
  if (
    configuration !== C.BIPED ||
    (paired.length !== 0 && paired.length !== 2) ||
    !bladeLoadout(stock)
  )
    return;
  const pose = bladePose(paired.length ? original : body);
  if (!pose) return;
  const { tower, eye, other } = pose;
  const sleeve = corroborate(pose.sleeve, L.RIGHT_ARM, reference, paired);
  if (!sleeve) return;
  const adjusted = joints(body, cuts, tower, sleeve, eye.lo[2]);
  if (!adjusted) return;
  const extended = other && corroborate(other, L.LEFT_ARM, reference, paired);
  const lateral = extended && extendedCuts(body, adjusted, extended);
  return {
    cuts: lateral ?? adjusted,
    place: (seats) =>
      place(
        seats,
        sleeve,
        tower,
        !!paired.length,
        lateral ? extended : undefined,
      ),
  };
}
