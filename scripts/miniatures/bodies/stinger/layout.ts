/**
 * Planes and seats of the Stinger that more than one of its parts keeps to.
 */
import { HEAD_DROP } from '../galleryCuts';

/** The eye paint in the source row: half its width, its lower and upper edge.
 * It marks the visible glass, and the gallery measures the head cut from it. */
const EYE_HALF = 3.9;
export const EYE_FLOOR = 84.8;
export const EYE_TOP = 87.2;
/** Half the width of the row's cockpit. */
const COCKPIT_HALF = 5.1;
/** The gallery takes a lost head off here, inside a box 0.4 of the cockpit's half width wider than
 * the paint. No other part may cross that height near the neck. */
export const HEAD_CUT = EYE_FLOOR - HEAD_DROP;
export const HEAD_BOX = EYE_HALF + 0.4 * COCKPIT_HALF;
/** The torso stops here, inside the collar: the floor a lost head leaves. */
export const NECK_FLOOR = HEAD_CUT - 1.5;

/** The chest is split where the gallery takes a lost side torso off: the
 * centre stops at CORE_HALF and the sides start at FLANK_IN. The build refuses
 * a body whose width puts the cut elsewhere. */
export const CORE_HALF = 11.75;
export const FLANK_IN = 12.45;

/** The gallery takes a lost leg off shell by shell, each by where its middle
 * lies, at a height it finds anew for each model. All it has chosen lie above
 * this one. */
export const HIP_CUT = 43;

/** The middle of the post that carries the head, front to back. The dark disc
 * the source row paints on the neck's floor has a middle of its own, y -5.2. */
export const NECK_Y = -3;
