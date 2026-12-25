/**
 * Quad Layout Configuration
 *
 * Defines the layout for four-legged BattleMechs with:
 * - Head at top front
 * - Center torso in middle
 * - Side torsos flanking
 * - Four legs at corners (front left/right, rear left/right)
 * - No arms (front legs replace arm functionality)
 */

import { MechLocation } from '@/types/construction';

import type {
  AnchorPoint,
  LayoutConstraint,
  MechLayoutConfig,
  PartDefinition,
} from '../LayoutTypes';

import {
  connectAnchors,
  edgeAnchor,
  layoutConfig,
  offsetAnchor,
  rectangularPart,
} from './HumanoidLayoutHelpers';

// ============================================================================
// Part Definitions
// ============================================================================

type PartSize = readonly [width: number, height: number];

/** The parts of a four-legged 'Mech; left and right are always one size. */
export function quadParts(size: {
  centerTorso: PartSize;
  head: PartSize;
  sideTorso: PartSize;
  frontLeg: PartSize;
  rearLeg: PartSize;
}): PartDefinition[] {
  const part = (
    id: MechLocation,
    [baseWidth, baseHeight]: PartSize,
    anchors: AnchorPoint[],
    isRoot?: boolean,
  ) => rectangularPart({ id, baseWidth, baseHeight, anchors, isRoot });
  // Hips sit on the inner edge, so the legs extend outward.
  const leftHip = [offsetAnchor('hip', 'top-right')];
  const rightHip = [offsetAnchor('hip', 'top-left')];

  return [
    part(
      MechLocation.CENTER_TORSO,
      size.centerTorso,
      [
        offsetAnchor('neck', 'top'),
        // Side anchors for side torsos - aligned at top
        edgeAnchor('left_side', 'left', 'left', 0),
        edgeAnchor('right_side', 'right', 'right', 0),
        // Front leg hip anchors - at bottom of center torso (like biped legs)
        edgeAnchor('front_left_hip', 'bottom', 'bottom', 0.2),
        edgeAnchor('front_right_hip', 'bottom', 'bottom', 0.8),
      ],
      true,
    ),
    part(MechLocation.HEAD, size.head, [offsetAnchor('neck', 'bottom')]),
    // Rear leg mount at 75% down - like the arm mount but lower
    part(MechLocation.LEFT_TORSO, size.sideTorso, [
      edgeAnchor('inner', 'right', 'right', 0),
      edgeAnchor('rear_leg_mount', 'left', 'left', 0.75),
    ]),
    part(MechLocation.RIGHT_TORSO, size.sideTorso, [
      edgeAnchor('inner', 'left', 'left', 0),
      edgeAnchor('rear_leg_mount', 'right', 'right', 0.75),
    ]),
    part(MechLocation.FRONT_LEFT_LEG, size.frontLeg, leftHip),
    part(MechLocation.FRONT_RIGHT_LEG, size.frontLeg, rightHip),
    part(MechLocation.REAR_LEFT_LEG, size.rearLeg, leftHip),
    part(MechLocation.REAR_RIGHT_LEG, size.rearLeg, rightHip),
  ];
}

// ============================================================================
// Layout Constraints
// ============================================================================

export const QUAD_CONSTRAINTS: LayoutConstraint[] = [
  // Head connects to center torso neck
  connectAnchors(
    'head-to-neck',
    { part: MechLocation.HEAD, anchor: 'bottom' },
    { part: MechLocation.CENTER_TORSO, anchor: 'neck' },
    5,
    100,
  ),

  // Left torso flanks center torso on the left
  connectAnchors(
    'left-torso-to-center',
    { part: MechLocation.LEFT_TORSO, anchor: 'inner' },
    { part: MechLocation.CENTER_TORSO, anchor: 'left_side' },
    0,
    90,
  ),

  // Right torso flanks center torso on the right
  connectAnchors(
    'right-torso-to-center',
    { part: MechLocation.RIGHT_TORSO, anchor: 'inner' },
    { part: MechLocation.CENTER_TORSO, anchor: 'right_side' },
    0,
    90,
  ),

  // Front left leg connects to center torso hip (like biped leg)
  connectAnchors(
    'front-left-leg-to-hip',
    { part: MechLocation.FRONT_LEFT_LEG, anchor: 'hip' },
    { part: MechLocation.CENTER_TORSO, anchor: 'front_left_hip' },
    5,
    80,
  ),

  // Front right leg connects to center torso hip (like biped leg)
  connectAnchors(
    'front-right-leg-to-hip',
    { part: MechLocation.FRONT_RIGHT_LEG, anchor: 'hip' },
    { part: MechLocation.CENTER_TORSO, anchor: 'front_right_hip' },
    5,
    80,
  ),

  // Rear left leg connects to left torso outer edge at lower portion
  connectAnchors(
    'rear-left-leg-to-torso',
    { part: MechLocation.REAR_LEFT_LEG, anchor: 'hip' },
    { part: MechLocation.LEFT_TORSO, anchor: 'rear_leg_mount' },
    0,
    70,
  ),

  // Rear right leg connects to right torso outer edge at lower portion
  connectAnchors(
    'rear-right-leg-to-torso',
    { part: MechLocation.REAR_RIGHT_LEG, anchor: 'hip' },
    { part: MechLocation.RIGHT_TORSO, anchor: 'rear_leg_mount' },
    0,
    70,
  ),
];

// ============================================================================
// Layout Configuration
// ============================================================================

/**
 * Geometric quad layout for HUD-style diagrams
 */
export const GEOMETRIC_QUAD_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'geometric-quad',
  name: 'Geometric Quad',
  style: 'geometric',
  parts: quadParts({
    centerTorso: [100, 120],
    head: [60, 45],
    sideTorso: [50, 110],
    frontLeg: [50, 90],
    rearLeg: [50, 90],
  }),
  constraints: QUAD_CONSTRAINTS,
  minGap: 5,
});

/**
 * BattleMech-style quad layout
 */
export const BATTLEMECH_QUAD_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'battlemech-quad',
  name: 'BattleMech Quad',
  style: 'realistic',
  parts: quadParts({
    centerTorso: [80, 100],
    head: [50, 35],
    sideTorso: [40, 80],
    frontLeg: [40, 90],
    rearLeg: [40, 90],
  }),
  constraints: QUAD_CONSTRAINTS,
  minGap: 4,
});

// ============================================================================
// All Quad Layouts
// ============================================================================

const QUAD_LAYOUTS: MechLayoutConfig[] = [
  GEOMETRIC_QUAD_LAYOUT,
  BATTLEMECH_QUAD_LAYOUT,
];

/**
 * Get a quad layout by ID
 */
export function getQuadLayout(id: string): MechLayoutConfig | undefined {
  return QUAD_LAYOUTS.find((layout) => layout.id === id);
}
