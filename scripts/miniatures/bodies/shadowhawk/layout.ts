/**
 * Proportions of the Shadow Hawk (original MekStation design): its joints,
 * stance and the numbers its parts have to agree on. The gauntlets, elbow
 * guards and pauldrons are in body coordinates and do not follow JOINTS.
 */
import { type Vec3 } from '../mesh';

export const WAIST = 60;
/** The upper waist ring's radius: the hip deck ends on it. */
export const WAIST_RING_R = 8.2;

/** Right-side joints; the left side mirrors them. */
export const JOINTS = {
  hip: [8.6, 0, 50],
  knee: [11.2, 5.4, 31.6],
  ankle: [12.4, -0.8, 10],
  shoulder: [22.8, -0.5, 79],
  elbow: [25.3, -0.8, 65.4],
  wrist: [25.6, 4.4, 53.6],
} satisfies Record<string, Vec3>;

/** Fore and aft offset of each foot; the knees take KNEE_SHARE of it. */
export const STANCE = { right: 3, left: -3 };
export const KNEE_SHARE = 0.6;
export const TOE_OUT = 9;

/** How far forward the neck's axis stands (y) and its radius, shared with its
 * collar. */
export const NECK = { y: 0.6, r: 4.6 };

/** The front face of the chest's back slab ... */
export const CHEST_BACK_FRONT = 3.8;
/** ... and the back of every front chest part, sunk into it. The slab's top
 * leans back to the same plane, flush with the keel. */
export const PLATE_BACK = CHEST_BACK_FRONT - 0.4;
/** The chest's top: the back slab, the rear and top ribs, the web, the keel's
 * rear edge and the jump pack end here. */
export const CHEST_TOP = 83.4;

/** The bottom of the cockpit glass. The gallery parts the head 4 below it
 * (the source row's cockpit half height, at least 4: gallery/cuts.ts). Torso
 * parts inside the head's cut box, x -8.3 to 7.3, stop under that plane and head
 * parts start over it. */
export const GLASS_BOTTOM = 88.8;
/** To 0.1, so a computed plane is the number the parts were drawn with: an
 * error of 1e-14 can flip the sign of a zero in a written normal. */
export const tenth = (v: number): number => Math.round(v * 10) / 10;
const HEAD_CUT = GLASS_BOTTOM - 4;
export const TORSO_TOP = tenth(HEAD_CUT - 0.4);
export const HEAD_FLOOR = tenth(HEAD_CUT + 1.2);

/** Half the width over the pauldrons and forearm blades, the widest points. */
export const HALF_WIDTH = 31;

/** The gallery parts a side torso 0.16 of the whole width from the middle
 * (gallery/cuts.ts, with the template in
 * miniatureHierarchy/bodySegmentation.ts). Centre-torso parts stop just inside
 * that plane ... */
const SIDE_CUT = 2 * HALF_WIDTH * 0.16;
export const CENTRE_EDGE = SIDE_CUT - 0.04;
/** ... and side-torso parts start just outside: no visible slot, no sliver. */
export const SIDE_EDGE = SIDE_CUT + 0.04;

export interface ILegJoints {
  readonly hip: Vec3;
  readonly knee: Vec3;
  readonly ankle: Vec3;
}
