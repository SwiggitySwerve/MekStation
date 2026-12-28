/**
 * Layout Validator
 *
 * Validates resolved layouts for overlaps, gap violations, and missing anchors.
 */

import { MechLocation } from '@/types/construction';

import {
  BoundingBox,
  MechLayoutConfig,
  ResolvedLayout,
  ResolvedPosition,
  ValidationError,
  ValidationResult,
} from './LayoutTypes';

// ============================================================================
// Bounding Box Utilities
// ============================================================================

/**
 * Check if two bounding boxes overlap
 */
function boxesOverlap(
  a: BoundingBox,
  b: BoundingBox,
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
 * Calculate the gap between two bounding boxes
 * Returns negative if overlapping, 0 if touching, positive if separated
 */
function calculateGap(a: BoundingBox, b: BoundingBox): number {
  // Calculate distances between edges
  const horizontalGap = Math.max(
    a.x - (b.x + b.width), // a is to the right of b
    b.x - (a.x + a.width), // b is to the right of a
  );

  const verticalGap = Math.max(
    a.y - (b.y + b.height), // a is below b
    b.y - (a.y + a.height), // b is below a
  );

  // Apart on both axes: the smaller gap
  if (horizontalGap > 0 && verticalGap > 0) {
    return Math.min(horizontalGap, verticalGap);
  }

  // Otherwise the larger one, negative when the boxes overlap
  return Math.max(horizontalGap, verticalGap);
}

// ============================================================================
// Connection Checking
// ============================================================================

/**
 * Check if two parts are connected by a constraint
 */
function arePartsConnected(
  config: MechLayoutConfig,
  part1: MechLocation,
  part2: MechLocation,
): boolean {
  return config.constraints.some(
    (c) =>
      (c.source.part === part1 && c.target.part === part2) ||
      (c.source.part === part2 && c.target.part === part1),
  );
}

/** Every two placed parts, each pair once. */
function* partPairs(
  layout: ResolvedLayout,
): Generator<[MechLocation, ResolvedPosition, MechLocation, ResolvedPosition]> {
  const placed = Object.entries(layout.positions) as Array<
    [MechLocation, ResolvedPosition]
  >;
  for (const [i, [loc1, pos1]] of placed.entries())
    for (const [loc2, pos2] of placed.slice(i + 1))
      if (pos1 && pos2) yield [loc1, pos1, loc2, pos2];
}

// ============================================================================
// Validation Checks
// ============================================================================

/**
 * Check for overlapping parts
 */
function checkOverlaps(
  layout: ResolvedLayout,
  config: MechLayoutConfig,
): ValidationError[] {
  const errors: ValidationError[] = [];

  for (const [loc1, pos1, loc2, pos2] of partPairs(layout)) {
    // Allow small overlaps for connected parts
    const tolerance = arePartsConnected(config, loc1, loc2) ? 2 : 0;

    if (boxesOverlap(pos1, pos2, tolerance)) {
      errors.push({
        type: 'overlap',
        parts: [loc1, loc2],
        message: `Parts ${loc1} and ${loc2} overlap`,
      });
    }
  }

  return errors;
}

/**
 * Check for gap violations between non-connected parts
 */
function checkGapViolations(
  layout: ResolvedLayout,
  config: MechLayoutConfig,
): ValidationError[] {
  const errors: ValidationError[] = [];

  for (const [loc1, pos1, loc2, pos2] of partPairs(layout)) {
    // Skip connected parts - they have their own gap rules
    if (arePartsConnected(config, loc1, loc2)) continue;

    const gap = calculateGap(pos1, pos2);

    if (gap >= 0 && gap < config.minGap) {
      errors.push({
        type: 'gap_violation',
        parts: [loc1, loc2],
        message: `Gap between ${loc1} and ${loc2} is ${gap.toFixed(1)}px, minimum is ${config.minGap}px`,
      });
    }
  }

  return errors;
}

/**
 * Symmetric part pairs that should never overlap
 * These are parts on opposite sides of the mech that must have separation
 */
const SYMMETRIC_PAIRS: Array<[MechLocation, MechLocation]> = [
  [MechLocation.LEFT_LEG, MechLocation.RIGHT_LEG],
  [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM],
  [MechLocation.LEFT_TORSO, MechLocation.RIGHT_TORSO],
];

/**
 * Check for overlapping symmetric parts (legs, arms, torsos)
 * These parts should never overlap regardless of connection status
 */
function checkSymmetricPartOverlaps(
  layout: ResolvedLayout,
  config: MechLayoutConfig,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const minSymmetricGap = config.minGap || 5;

  for (const [leftPart, rightPart] of SYMMETRIC_PAIRS) {
    const leftPos = layout.positions[leftPart];
    const rightPos = layout.positions[rightPart];

    if (!leftPos || !rightPos) continue;

    const gap = calculateGap(leftPos, rightPos);

    if (gap < 0) {
      // Parts overlap
      errors.push({
        type: 'overlap',
        parts: [leftPart, rightPart],
        message: `Symmetric parts ${leftPart} and ${rightPart} overlap by ${Math.abs(gap).toFixed(1)}px - they must have separation`,
      });
    } else if (gap < minSymmetricGap) {
      // Parts are too close
      errors.push({
        type: 'gap_violation',
        parts: [leftPart, rightPart],
        message: `Symmetric parts ${leftPart} and ${rightPart} have only ${gap.toFixed(1)}px gap, minimum is ${minSymmetricGap}px`,
      });
    }
  }

  return errors;
}

/**
 * Check for missing parts that are referenced in constraints
 */
function checkMissingParts(
  layout: ResolvedLayout,
  config: MechLayoutConfig,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const resolvedParts = new Set(
    Object.keys(layout.positions) as MechLocation[],
  );

  for (const constraint of config.constraints) {
    for (const { part } of [constraint.source, constraint.target]) {
      if (!resolvedParts.has(part)) {
        errors.push({
          type: 'missing_part',
          parts: [part],
          message: `Part ${part} is referenced but not resolved`,
          constraint,
        });
      }
    }
  }

  return errors;
}

/**
 * Check for missing anchors
 */
function checkMissingAnchors(
  layout: ResolvedLayout,
  config: MechLayoutConfig,
): ValidationError[] {
  const errors: ValidationError[] = [];

  for (const constraint of config.constraints) {
    for (const { part, anchor } of [constraint.source, constraint.target]) {
      if (!anchor) continue;
      const pos = layout.positions[part];
      if (pos && !pos.anchors[anchor]) {
        errors.push({
          type: 'missing_anchor',
          parts: [part],
          message: `Anchor '${anchor}' not found on part ${part}`,
          constraint,
        });
      }
    }
  }

  return errors;
}

// ============================================================================
// Main Validation Function
// ============================================================================

/**
 * Validate a resolved layout against its configuration
 */
export function validateLayout(
  layout: ResolvedLayout,
  config: MechLayoutConfig,
): ValidationResult {
  const errors: ValidationError[] = [
    ...checkMissingParts(layout, config),
    ...checkMissingAnchors(layout, config),
    ...checkOverlaps(layout, config),
    ...checkGapViolations(layout, config),
    ...checkSymmetricPartOverlaps(layout, config),
  ];

  return {
    valid: errors.length === 0,
    errors,
  };
}
