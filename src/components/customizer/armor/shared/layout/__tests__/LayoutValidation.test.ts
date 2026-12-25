/**
 * Layout Validation Tests
 *
 * Tests to ensure all mech layout configurations are geometrically valid:
 * - No overlapping parts (except connected parts with small tolerance)
 * - All constraints are satisfied
 * - All parts are resolved
 * - Symmetric parts have proper separation
 */

import { MechLocation } from '@/types/construction';

import { resolveLayout } from '../LayoutEngine';
import {
  GEOMETRIC_BIPED_LAYOUT,
  REALISTIC_BIPED_LAYOUT,
  MEGAMEK_BIPED_LAYOUT,
  BATTLEMECH_BIPED_LAYOUT,
} from '../layouts/BipedLayout';
import {
  GEOMETRIC_LAM_LAYOUT,
  BATTLEMECH_LAM_LAYOUT,
} from '../layouts/LAMLayout';
import {
  GEOMETRIC_QUAD_LAYOUT,
  BATTLEMECH_QUAD_LAYOUT,
} from '../layouts/QuadLayout';
import {
  GEOMETRIC_QUADVEE_LAYOUT,
  BATTLEMECH_QUADVEE_LAYOUT,
} from '../layouts/QuadVeeLayout';
import {
  GEOMETRIC_TRIPOD_LAYOUT,
  BATTLEMECH_TRIPOD_LAYOUT,
} from '../layouts/TripodLayout';
import {
  MechLayoutConfig,
  ResolvedLayout,
  ResolvedPosition,
} from '../LayoutTypes';
import { validateLayout, formatValidationResult } from '../LayoutValidator';

/**
 * All layouts to test
 */
const ALL_LAYOUTS: MechLayoutConfig[] = [
  // Biped layouts
  GEOMETRIC_BIPED_LAYOUT,
  REALISTIC_BIPED_LAYOUT,
  MEGAMEK_BIPED_LAYOUT,
  BATTLEMECH_BIPED_LAYOUT,
  // Quad layouts
  GEOMETRIC_QUAD_LAYOUT,
  BATTLEMECH_QUAD_LAYOUT,
  // Tripod layouts
  GEOMETRIC_TRIPOD_LAYOUT,
  BATTLEMECH_TRIPOD_LAYOUT,
  // LAM layouts
  GEOMETRIC_LAM_LAYOUT,
  BATTLEMECH_LAM_LAYOUT,
  // QuadVee layouts
  GEOMETRIC_QUADVEE_LAYOUT,
  BATTLEMECH_QUADVEE_LAYOUT,
];

/**
 * Check if two bounding boxes overlap
 */
function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  tolerance: number = 0,
): boolean {
  return !(
    a.x + a.width <= b.x + tolerance ||
    b.x + b.width <= a.x + tolerance ||
    a.y + a.height <= b.y + tolerance ||
    b.y + b.height <= a.y + tolerance
  );
}

/**
 * Calculate overlap amount between two boxes
 * Returns { horizontal, vertical } overlap amounts (negative if no overlap)
 */
function calculateOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): { horizontal: number; vertical: number } {
  const horizontalOverlap =
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const verticalOverlap =
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);

  return {
    horizontal: horizontalOverlap,
    vertical: verticalOverlap,
  };
}

describe('Layout Validation', () => {
  describe.each(ALL_LAYOUTS)('$name ($id)', (config) => {
    let layout: ResolvedLayout;

    beforeAll(() => {
      layout = resolveLayout(config);
    });

    it('should resolve all parts defined in the config', () => {
      const resolvedParts = Object.keys(layout.positions);
      const configParts = config.parts.map((p) => p.id);

      for (const part of configParts) {
        expect(resolvedParts).toContain(part);
      }
    });

    it('should have valid viewBox', () => {
      expect(layout.viewBox).toBeDefined();
      expect(layout.viewBox).not.toBe('');

      const viewBoxParts = layout.viewBox.split(' ').map(Number);
      expect(viewBoxParts).toHaveLength(4);
      expect(viewBoxParts.every((n) => !isNaN(n))).toBe(true);
    });

    it('should pass validation without errors', () => {
      const result = validateLayout(layout, config);

      if (!result.valid) {
        console.error(`Validation failed for ${config.name}:`);
        console.error(formatValidationResult(result));
      }

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should have positive dimensions for all parts', () => {
      for (const [_loc, pos] of Object.entries(layout.positions) as Array<
        [MechLocation, ResolvedPosition]
      >) {
        expect(pos.width).toBeGreaterThan(0);
        expect(pos.height).toBeGreaterThan(0);
      }
    });

    it('should have all parts within viewBox bounds', () => {
      const viewBoxParts = layout.viewBox.split(' ').map(Number);
      const [vbX, vbY, vbWidth, vbHeight] = viewBoxParts;

      for (const [_loc, pos] of Object.entries(layout.positions) as Array<
        [MechLocation, ResolvedPosition]
      >) {
        expect(pos.x).toBeGreaterThanOrEqual(vbX);
        expect(pos.y).toBeGreaterThanOrEqual(vbY);
        expect(pos.x + pos.width).toBeLessThanOrEqual(vbX + vbWidth);
        expect(pos.y + pos.height).toBeLessThanOrEqual(vbY + vbHeight);
      }
    });
  });
});

/**
 * Specific tests for quad-type layouts to ensure legs don't overlap with torsos
 */
describe('Quad Layout Specific Tests', () => {
  const quadLayouts = [
    GEOMETRIC_QUAD_LAYOUT,
    BATTLEMECH_QUAD_LAYOUT,
    GEOMETRIC_QUADVEE_LAYOUT,
    BATTLEMECH_QUADVEE_LAYOUT,
  ];

  describe.each(quadLayouts)('$name', (config) => {
    let layout: ResolvedLayout;

    beforeAll(() => {
      layout = resolveLayout(config);
    });

    it('should have front legs not overlapping with side torsos', () => {
      const frontLeftLeg = layout.positions[MechLocation.FRONT_LEFT_LEG];
      const frontRightLeg = layout.positions[MechLocation.FRONT_RIGHT_LEG];
      const leftTorso = layout.positions[MechLocation.LEFT_TORSO];
      const rightTorso = layout.positions[MechLocation.RIGHT_TORSO];

      if (frontLeftLeg && leftTorso) {
        const overlap = boxesOverlap(
          {
            x: frontLeftLeg.x,
            y: frontLeftLeg.y,
            width: frontLeftLeg.width,
            height: frontLeftLeg.height,
          },
          {
            x: leftTorso.x,
            y: leftTorso.y,
            width: leftTorso.width,
            height: leftTorso.height,
          },
        );

        if (overlap) {
          const overlapAmount = calculateOverlap(
            {
              x: frontLeftLeg.x,
              y: frontLeftLeg.y,
              width: frontLeftLeg.width,
              height: frontLeftLeg.height,
            },
            {
              x: leftTorso.x,
              y: leftTorso.y,
              width: leftTorso.width,
              height: leftTorso.height,
            },
          );
          console.error(
            `Front Left Leg overlaps Left Torso: ${overlapAmount.horizontal.toFixed(1)}px horizontal, ${overlapAmount.vertical.toFixed(1)}px vertical`,
          );
        }

        expect(overlap).toBe(false);
      }

      if (frontRightLeg && rightTorso) {
        const overlap = boxesOverlap(
          {
            x: frontRightLeg.x,
            y: frontRightLeg.y,
            width: frontRightLeg.width,
            height: frontRightLeg.height,
          },
          {
            x: rightTorso.x,
            y: rightTorso.y,
            width: rightTorso.width,
            height: rightTorso.height,
          },
        );

        if (overlap) {
          const overlapAmount = calculateOverlap(
            {
              x: frontRightLeg.x,
              y: frontRightLeg.y,
              width: frontRightLeg.width,
              height: frontRightLeg.height,
            },
            {
              x: rightTorso.x,
              y: rightTorso.y,
              width: rightTorso.width,
              height: rightTorso.height,
            },
          );
          console.error(
            `Front Right Leg overlaps Right Torso: ${overlapAmount.horizontal.toFixed(1)}px horizontal, ${overlapAmount.vertical.toFixed(1)}px vertical`,
          );
        }

        expect(overlap).toBe(false);
      }
    });

    it('should have rear legs not overlapping with side torsos', () => {
      const rearLeftLeg = layout.positions[MechLocation.REAR_LEFT_LEG];
      const rearRightLeg = layout.positions[MechLocation.REAR_RIGHT_LEG];
      const leftTorso = layout.positions[MechLocation.LEFT_TORSO];
      const rightTorso = layout.positions[MechLocation.RIGHT_TORSO];

      if (rearLeftLeg && leftTorso) {
        const overlap = boxesOverlap(
          {
            x: rearLeftLeg.x,
            y: rearLeftLeg.y,
            width: rearLeftLeg.width,
            height: rearLeftLeg.height,
          },
          {
            x: leftTorso.x,
            y: leftTorso.y,
            width: leftTorso.width,
            height: leftTorso.height,
          },
        );
        expect(overlap).toBe(false);
      }

      if (rearRightLeg && rightTorso) {
        const overlap = boxesOverlap(
          {
            x: rearRightLeg.x,
            y: rearRightLeg.y,
            width: rearRightLeg.width,
            height: rearRightLeg.height,
          },
          {
            x: rightTorso.x,
            y: rightTorso.y,
            width: rightTorso.width,
            height: rightTorso.height,
          },
        );
        expect(overlap).toBe(false);
      }
    });
  });
});
