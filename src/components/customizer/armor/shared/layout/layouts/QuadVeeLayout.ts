/**
 * QuadVee Layout Configuration
 *
 * Defines the layout for QuadVee BattleMechs which can transform between:
 * - Mech mode (quad/four-legged configuration)
 * - Vehicle mode (tracked/wheeled ground vehicle)
 *
 * This layout represents the Mech mode configuration, which is similar
 * to standard Quad layout but may have slightly different proportions
 * to accommodate transformation equipment.
 *
 * QuadVees use the same locations as Quad mechs:
 * - HEAD, CENTER_TORSO, LEFT_TORSO, RIGHT_TORSO
 * - FRONT_LEFT_LEG, FRONT_RIGHT_LEG, REAR_LEFT_LEG, REAR_RIGHT_LEG
 */

import type { MechLayoutConfig } from '../LayoutTypes';

import { layoutConfig } from './HumanoidLayoutHelpers';
import { QUAD_CONSTRAINTS, quadParts } from './QuadLayout';

// ============================================================================
// Layout Configuration
// ============================================================================

/**
 * Geometric QuadVee layout for HUD-style diagrams
 */
export const GEOMETRIC_QUADVEE_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'geometric-quadvee',
  name: 'Geometric QuadVee',
  style: 'geometric',
  parts: quadParts({
    centerTorso: [110, 130],
    head: [55, 40],
    sideTorso: [55, 120],
    frontLeg: [50, 110],
    rearLeg: [50, 100],
  }),
  constraints: QUAD_CONSTRAINTS,
  minGap: 5,
});

/**
 * BattleMech-style QuadVee layout
 */
export const BATTLEMECH_QUADVEE_LAYOUT: MechLayoutConfig = layoutConfig({
  id: 'battlemech-quadvee',
  name: 'BattleMech QuadVee',
  style: 'realistic',
  parts: quadParts({
    centerTorso: [90, 110],
    head: [45, 32],
    sideTorso: [45, 90],
    frontLeg: [42, 95],
    rearLeg: [42, 95],
  }),
  constraints: QUAD_CONSTRAINTS,
  minGap: 4,
});

// ============================================================================
// All QuadVee Layouts
// ============================================================================

const QUADVEE_LAYOUTS: MechLayoutConfig[] = [
  GEOMETRIC_QUADVEE_LAYOUT,
  BATTLEMECH_QUADVEE_LAYOUT,
];

/**
 * Get a QuadVee layout by ID
 */
export function getQuadVeeLayout(id: string): MechLayoutConfig | undefined {
  return QUADVEE_LAYOUTS.find((layout) => layout.id === id);
}
