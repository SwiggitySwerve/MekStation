import { SIDE_CUT_SHARE } from '../galleryCuts';

// The outside edges of the pauldrons set the gallery's section planes.
export const HALF_WIDTH = 40;
export const CENTRE = 2 * HALF_WIDTH * SIDE_CUT_SHARE;
export const ARM_CUT_SHARE = 0.3;
export const ARM = 2 * HALF_WIDTH * ARM_CUT_SHARE;
export const BAY = (CENTRE + ARM) / 2;
export const WAIST = 54.4;
export const CHEST_BASE = 57;
export const SHOULDER = { y: -2, z: 75 };
export const GLASS = 87;
