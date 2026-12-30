import { MechLocation } from '@/types/construction';

import type { SilhouetteConfig } from './MechSilhouette.types';

import { QUAD_SILHOUETTE } from './MechSilhouette.quad';
import { TRIPOD_SILHOUETTE } from './MechSilhouette.tripod';

// At 48 px the allocation diagram's arms are only four pixels wide.
// The wider stance and shoulders leave room for a legible damage mark.
export const COMPACT_BIPED_SILHOUETTE: SilhouetteConfig = {
  viewBox: '0 0 56 72',
  locations: {
    [MechLocation.HEAD]: {
      x: 22,
      y: 2,
      width: 12,
      height: 9,
      path: 'M24 2h8l2 4v5H22V6z',
    },
    [MechLocation.LEFT_ARM]: {
      x: 1,
      y: 15,
      width: 12,
      height: 28,
      path: 'M10 15H4L1 27l2 11 3 5 5-1v-9l2-3z',
    },
    [MechLocation.RIGHT_ARM]: {
      x: 43,
      y: 15,
      width: 12,
      height: 28,
      path: 'M46 15h6l3 12-2 11-3 5-5-1v-9l-2-3z',
    },
    [MechLocation.LEFT_LEG]: {
      x: 5,
      y: 32,
      width: 19,
      height: 38,
      path: 'M15 32l8 2 1 6-5 13 1 6-4 10-11 1v-5l4-4 1-13z',
    },
    [MechLocation.RIGHT_LEG]: {
      x: 32,
      y: 32,
      width: 19,
      height: 38,
      path: 'M41 32l-8 2-1 6 5 13-1 6 4 10 11 1v-5l-4-4-1-13z',
    },
    [MechLocation.LEFT_TORSO]: {
      x: 10,
      y: 10,
      width: 11,
      height: 21,
      path: 'M10 13l4-3h7l-1 21-7-2-3-8z',
    },
    [MechLocation.RIGHT_TORSO]: {
      x: 35,
      y: 10,
      width: 11,
      height: 21,
      path: 'M46 13l-4-3h-7l1 21 7-2 3-8z',
    },
    [MechLocation.CENTER_TORSO]: {
      x: 21,
      y: 12,
      width: 14,
      height: 27,
      path: 'M32 12h2l1 5v14l-3 8h-8l-3-8V17l2-5z',
    },
  },
};

// Center the plates without the allocation diagram's legend space. The
// narrow limbs need a little extra room at the edges for the loss marks.
export function compactMechSilhouette(
  isQuad?: boolean,
  isTripod?: boolean,
): SilhouetteConfig & { readonly unit: number } {
  if (isQuad)
    return {
      locations: QUAD_SILHOUETTE.locations,
      viewBox: '-8 -8 316 286',
      unit: 5,
    };
  if (isTripod)
    return {
      locations: TRIPOD_SILHOUETTE.locations,
      viewBox: '-12 -4 324 322',
      unit: 5,
    };
  return { ...COMPACT_BIPED_SILHOUETTE, unit: 1 };
}
