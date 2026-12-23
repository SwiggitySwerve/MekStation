/**
 * Turning a token on the hex map. Every ground unit with a front, vehicles
 * included, faces one of the six hex sides (Facing 0-5). Aerospace units show
 * a heading and velocity instead; infantry and battle armor have no front.
 */

/**
 * Friendly direction labels for the six hex facings.
 * Aligns with the Facing enum (0=North through 5=Northwest). This is the one
 * owner of the hex6 abbreviations; the picker and unit-position helpers read it.
 */
export const HEX6_LABELS: readonly string[] = [
  'N',
  'NE',
  'SE',
  'S',
  'SW',
  'NW',
] as const;

// =============================================================================
// Rotation Helpers
// =============================================================================

/**
 * Convert a 6-hex Facing value (0-5) to a clockwise SVG rotation in degrees.
 * North (0) → 0°, Northeast (1) → 60°, …, Northwest (5) → 300°.
 */
export function hex6ToRotationDeg(facing: number): number {
  return ((facing % 6) * 60 + 360) % 360;
}

/**
 * Convert an 8-cardinal direction index (0=N through 7=NW) to a clockwise
 * SVG rotation in degrees. N → 0°, NE → 45°, …, NW → 315°.
 */
export function cardinal8ToRotationDeg(direction: number): number {
  return ((direction % 8) * 45 + 360) % 360;
}

/**
 * Convert a heading (0-360°) and velocity to an SVG velocity-vector endpoint
 * relative to a token centre at (0,0). Callers draw a line from (0,0) to the
 * returned point.
 *
 * @param headingDeg - Clockwise heading in degrees (0 = North = up in SVG).
 * @param velocity   - Speed in thrust points.
 * @param pixelsPerUnit - Scale factor (default 4px per thrust point).
 */
export function velocityVectorEndpoint(
  headingDeg: number,
  velocity: number,
  pixelsPerUnit = 4,
): { x: number; y: number } {
  // SVG y-axis is inverted (positive = down), so North (heading 0) maps to
  // angle -90° in standard trig. We rotate by (heading - 90)° in radians.
  const rad = ((headingDeg - 90) * Math.PI) / 180;
  const length = velocity * pixelsPerUnit;
  return {
    x: Math.cos(rad) * length,
    y: Math.sin(rad) * length,
  };
}
