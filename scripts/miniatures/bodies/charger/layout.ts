/** The splits follow the gallery's section cuts. All lengths are in hundredths
 * of standing height, in the frame of the waist bearing. */
import { HEAD_DROP, SIDE_CUT_SHARE } from '../galleryCuts';

export const WAIST = 56;
export const SPAN = 78;
export const CORE = SIDE_CUT_SHARE * SPAN;
export const FLANK = 0.3 * SPAN;
export const SHOULDER = 81;
export const GLASS = 93;
export const NECK = GLASS - HEAD_DROP;
export const HIP = 48;
export const HIP_HALF = 8;
