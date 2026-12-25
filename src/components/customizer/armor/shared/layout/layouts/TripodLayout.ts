/**
 * Tripod Layout Configuration
 *
 * Defines the layout for three-legged BattleMechs with:
 * - Head at top
 * - Center torso in middle with side torsos flanking
 * - Arms on the outside
 * - Three legs arranged in a triangle pattern
 */

import { MechLocation } from '@/types/construction';

import type {
  LayoutConstraint,
  MechLayoutConfig,
  PartDefinition,
} from '../LayoutTypes';

import { BIPED_PARTS, HUMANOID_JOINTS } from './BipedLayout';
import {
  connectAnchors,
  edgeAnchor,
  layoutConfig,
  offsetAnchor,
  rectangularPart,
  resizePart,
} from './HumanoidLayoutHelpers';

// ============================================================================
// Part Definitions
// ============================================================================

const HEAD: PartDefinition = rectangularPart({
  id: MechLocation.HEAD,
  baseWidth: 70,
  baseHeight: 55,
  anchors: [offsetAnchor('neck', 'bottom')],
});

const CENTER_TORSO: PartDefinition = rectangularPart({
  id: MechLocation.CENTER_TORSO,
  baseWidth: 110,
  baseHeight: 115,
  isRoot: true,
  anchors: [
    offsetAnchor('neck', 'top'),
    // Three leg anchors in triangular arrangement
    // Left and right legs at bottom corners
    edgeAnchor('left_hip', 'bottom', 'bottom', 0.2),
    edgeAnchor('right_hip', 'bottom', 'bottom', 0.8),
    // Center leg at bottom center
    edgeAnchor('center_hip', 'bottom', 'bottom', 0.5),
    // Side anchors for side torsos
    edgeAnchor('left_side', 'left', 'left', 0),
    edgeAnchor('right_side', 'right', 'right', 0),
  ],
});

const { LEFT_TORSO, RIGHT_TORSO, LEFT_ARM, RIGHT_ARM } = BIPED_PARTS;
const LEFT_LEG = resizePart(BIPED_PARTS.LEFT_LEG, 50, 140);
const RIGHT_LEG = resizePart(BIPED_PARTS.RIGHT_LEG, 50, 140);

const CENTER_LEG: PartDefinition = rectangularPart({
  id: MechLocation.CENTER_LEG,
  baseWidth: 55,
  baseHeight: 150,
  anchors: [offsetAnchor('hip', 'top')],
});

// ============================================================================
// Layout Constraints
// ============================================================================

const TRIPOD_CONSTRAINTS: LayoutConstraint[] = [
  ...HUMANOID_JOINTS,

  // Center leg connects to center torso
  connectAnchors(
    'center-leg-to-hip',
    { part: MechLocation.CENTER_LEG, anchor: 'hip' },
    { part: MechLocation.CENTER_TORSO, anchor: 'center_hip' },
    5,
    70,
  ),
];

// ============================================================================
// Layout Configuration
// ============================================================================

/**
 * Geometric tripod layout for HUD-style diagrams
 */
export const GEOMETRIC_TRIPOD_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'geometric-tripod',
  name: 'Geometric Tripod',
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
    CENTER_LEG,
  ],
  constraints: TRIPOD_CONSTRAINTS,
  minGap: 2, // Compact tripod layout allows tighter spacing
});

/**
 * BattleMech-style tripod layout
 */
export const BATTLEMECH_TRIPOD_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'battlemech-tripod',
  name: 'BattleMech Tripod',
  style: 'realistic',
  parts: [
    resizePart(CENTER_TORSO, 90, 100),
    resizePart(HEAD, 50, 40),
    resizePart(LEFT_TORSO, 50, 90),
    resizePart(RIGHT_TORSO, 50, 90),
    resizePart(LEFT_ARM, 26, 120),
    resizePart(RIGHT_ARM, 26, 120),
    resizePart(LEFT_LEG, 40, 110),
    resizePart(RIGHT_LEG, 40, 110),
    resizePart(CENTER_LEG, 45, 120),
  ],
  constraints: TRIPOD_CONSTRAINTS,
  minGap: 4,
});

// ============================================================================
// All Tripod Layouts
// ============================================================================

const TRIPOD_LAYOUTS: MechLayoutConfig[] = [
  GEOMETRIC_TRIPOD_LAYOUT,
  BATTLEMECH_TRIPOD_LAYOUT,
];

/**
 * Get a tripod layout by ID
 */
export function getTripodLayout(id: string): MechLayoutConfig | undefined {
  return TRIPOD_LAYOUTS.find((layout) => layout.id === id);
}
