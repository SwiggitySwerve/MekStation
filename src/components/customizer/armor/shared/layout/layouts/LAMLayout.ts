/**
 * LAM (Land-Air Mech) Layout Configuration
 *
 * Defines the layout for Land-Air Mechs which can transform between:
 * - Mech mode (biped configuration)
 * - AirMech mode (transitional)
 * - Fighter mode (aerospace configuration)
 *
 * This layout represents the Mech mode configuration with visual hints
 * of the transformation capability (slightly different proportions).
 *
 * Note: LAMs are limited to 55 tons max and use specific equipment
 * (Landing Gear, Avionics) for transformation capability.
 */

import { MechLocation } from '@/types/construction';

import type { MechLayoutConfig, PartDefinition } from '../LayoutTypes';

import { BIPED_PARTS, HUMANOID_JOINTS } from './BipedLayout';
import {
  edgeAnchor,
  layoutConfig,
  offsetAnchor,
  rectangularPart,
  resizePart,
} from './HumanoidLayoutHelpers';

// ============================================================================
// Part Definitions (LAM Mech Mode)
// ============================================================================

const HEAD: PartDefinition = rectangularPart({
  id: MechLocation.HEAD,
  baseWidth: 65,
  baseHeight: 50,
  anchors: [offsetAnchor('neck', 'bottom')],
});

const CENTER_TORSO: PartDefinition = rectangularPart({
  id: MechLocation.CENTER_TORSO,
  baseWidth: 100,
  baseHeight: 110,
  isRoot: true,
  anchors: [
    offsetAnchor('neck', 'top'),
    edgeAnchor('left_side', 'left', 'left', 0),
    edgeAnchor('right_side', 'right', 'right', 0),
    edgeAnchor('left_hip', 'bottom', 'bottom', 0.25),
    edgeAnchor('right_hip', 'bottom', 'bottom', 0.75),
  ],
});

const LEFT_TORSO: PartDefinition = rectangularPart({
  id: MechLocation.LEFT_TORSO,
  baseWidth: 70,
  baseHeight: 100,
  anchors: [
    edgeAnchor('inner', 'right', 'right', 0),
    edgeAnchor('arm_mount', 'left', 'left', 0.2),
  ],
});

const RIGHT_TORSO: PartDefinition = rectangularPart({
  id: MechLocation.RIGHT_TORSO,
  baseWidth: 70,
  baseHeight: 100,
  anchors: [
    edgeAnchor('inner', 'left', 'left', 0),
    edgeAnchor('arm_mount', 'right', 'right', 0.2),
  ],
});

/** A biped limb at the LAM's size, with anchors the two do not share. */
function lamLimb(
  part: PartDefinition,
  baseWidth: number,
  baseHeight: number,
): PartDefinition {
  return {
    ...resizePart(part, baseWidth, baseHeight),
    anchors: part.anchors.map((anchor) => ({
      ...anchor,
      offset: anchor.offset && { ...anchor.offset },
    })),
  };
}

const LEFT_ARM = lamLimb(BIPED_PARTS.LEFT_ARM, 30, 130);
const RIGHT_ARM = lamLimb(BIPED_PARTS.RIGHT_ARM, 30, 130);
const LEFT_LEG = lamLimb(BIPED_PARTS.LEFT_LEG, 50, 130);
const RIGHT_LEG = lamLimb(BIPED_PARTS.RIGHT_LEG, 50, 130);

// ============================================================================
// Layout Configuration
// ============================================================================

/**
 * Geometric LAM layout for HUD-style diagrams
 */
export const GEOMETRIC_LAM_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'geometric-lam',
  name: 'Geometric LAM',
  style: 'geometric',
  parts: [
    CENTER_TORSO,
    HEAD,
    LEFT_TORSO,
    RIGHT_TORSO,
    LEFT_ARM,
    RIGHT_ARM,
    LEFT_LEG,
    RIGHT_LEG,
  ],
  constraints: HUMANOID_JOINTS,
  minGap: 5,
});

/**
 * BattleMech-style LAM layout
 */
export const BATTLEMECH_LAM_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'battlemech-lam',
  name: 'BattleMech LAM',
  style: 'realistic',
  parts: [
    resizePart(CENTER_TORSO, 70, 90),
    resizePart(HEAD, 50, 35),
    resizePart(LEFT_TORSO, 55, 85),
    resizePart(RIGHT_TORSO, 55, 85),
    resizePart(LEFT_ARM, 24, 100),
    resizePart(RIGHT_ARM, 24, 100),
    resizePart(LEFT_LEG, 40, 105),
    resizePart(RIGHT_LEG, 40, 105),
  ],
  constraints: HUMANOID_JOINTS,
  minGap: 4,
});
