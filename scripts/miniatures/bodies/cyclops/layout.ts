/**
 * The Cyclops measurements that both the body and its section cuts follow. No
 * imports, so that the gallery can read them without building the body.
 *
 * A section cut takes a shell away when the middle of the shell, the mean of
 * its triangle centres, lies beyond the cut's plane. A shell may cross a plane;
 * its middle decides.
 */

/** Half the width of the hull core. */
export const CORE_HALF = 8.2;
/** The neck post is trimmed to this height, a flat plug under the collar. */
export const PLUG_TOP = 81.15;
/** The rear deck overlaps the top of the core by this much and no more: the
 * two look like one shell to the gallery, and their shared middle would rise to
 * the head's plane. */
export const DECK_START = PLUG_TOP - 0.05;
/** The front of the rear deck. */
export const DECK_FRONT = -3.9;
/** The artist's thighs are trimmed level here; the hip covers sit on it. */
export const THIGH_TOP = 57;

/** The bulkhead ribs inside each side torso: their middle and thickness along
 * X. Their outer face is the last thing of the centre line that stays. */
export const RIB = { x: CORE_HALF + 0.13, thick: 1.05 };

/** The joint drums along X: inner face, length and radius. Their middles stay
 * inside the planes of the limbs that hang on them. */
export const SHOULDER_SOCKET = { x0: 17.5, len: 5.9, r: 4.2 };
export const HIP_SOCKET = { x0: 5.5, len: 4.8, r: 4.4 };

/** Where the section cuts go, in percent of the print's height, which is the
 * body's own unit. The right side's values; the left is mirrored. */
export const CUTS = {
  /** Just outside the ribs: everything of a side torso lies further out. */
  sideTorso: RIB.x + RIB.thick / 2 + 0.015,
  /** Between the shoulder socket's middle and the upper arm's shells. */
  upperArm: 22,
  head: {
    /** Between the neck collar, which stays, and the neck stub, which leaves
     * with the head. */
    z: 81.6,
    halfWidth: 9.4,
    /** Just behind the rear deck's front face: the deck and antenna stay. */
    back: DECK_FRONT - 0.1,
  },
  /** Between the hip socket's middle and the knee hubs' middles; the box
   * reaches up to just above the leg's hip cap. */
  thigh: { x: 9.58, z: 61 },
};
