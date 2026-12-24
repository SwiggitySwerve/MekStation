import { HEAD_DROP, SIDE_CUT_SHARE } from '../galleryCuts';

export const HALF_WIDTH = 47;
// The inner walls meet the prow on the loss plane. The outer walls meet
// the arm drums, which the gallery lifts out as whole shells.
export const PROW = 2 * HALF_WIDTH * SIDE_CUT_SHARE;
export const ARM = 32.5;
export const WAIST = 51.6;
export const NECK_Y = 1;
export const GLASS_BASE = 87.2;
export const HEAD_CUT = GLASS_BASE - HEAD_DROP;
