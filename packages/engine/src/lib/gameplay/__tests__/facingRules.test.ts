/**
 * Tests for the facing helpers.
 *
 * @spec openspec/changes/add-per-type-hex-tokens/specs/tactical-map-interface/spec.md
 *        §Per-Type Facing Rules
 */

import {
  hex6ToRotationDeg,
  cardinal8ToRotationDeg,
  velocityVectorEndpoint,
  HEX6_LABELS,
} from '../facingRules';

// =============================================================================
// hex6ToRotationDeg — 6 canonical hex facings
// =============================================================================

describe('hex6ToRotationDeg', () => {
  const cases: Array<{ facing: number; expectedDeg: number; label: string }> = [
    { facing: 0, expectedDeg: 0, label: 'North' },
    { facing: 1, expectedDeg: 60, label: 'Northeast' },
    { facing: 2, expectedDeg: 120, label: 'Southeast' },
    { facing: 3, expectedDeg: 180, label: 'South' },
    { facing: 4, expectedDeg: 240, label: 'Southwest' },
    { facing: 5, expectedDeg: 300, label: 'Northwest' },
  ];

  it.each(cases)(
    'facing $facing ($label) → $expectedDeg°',
    ({ facing, expectedDeg }) => {
      expect(hex6ToRotationDeg(facing)).toBe(expectedDeg);
    },
  );

  it('wraps values >= 6 back to the correct quadrant', () => {
    // 6 mod 6 = 0 → 0°
    expect(hex6ToRotationDeg(6)).toBe(0);
    // 7 mod 6 = 1 → 60°
    expect(hex6ToRotationDeg(7)).toBe(60);
  });

  it('handles negative facing values gracefully via modulo normalisation', () => {
    // (-1 % 6) * 60 = -60; (-60 + 360) % 360 = 300 (= Northwest = facing 5)
    expect(hex6ToRotationDeg(-1)).toBe(300);
  });
});

// =============================================================================
// cardinal8ToRotationDeg — 8 cardinal directions
// =============================================================================

describe('cardinal8ToRotationDeg', () => {
  const cases: Array<{ dir: number; expectedDeg: number; label: string }> = [
    { dir: 0, expectedDeg: 0, label: 'N' },
    { dir: 1, expectedDeg: 45, label: 'NE' },
    { dir: 2, expectedDeg: 90, label: 'E' },
    { dir: 3, expectedDeg: 135, label: 'SE' },
    { dir: 4, expectedDeg: 180, label: 'S' },
    { dir: 5, expectedDeg: 225, label: 'SW' },
    { dir: 6, expectedDeg: 270, label: 'W' },
    { dir: 7, expectedDeg: 315, label: 'NW' },
  ];

  it.each(cases)(
    'direction $dir ($label) → $expectedDeg°',
    ({ dir, expectedDeg }) => {
      expect(cardinal8ToRotationDeg(dir)).toBe(expectedDeg);
    },
  );

  it('wraps direction 8 back to 0°', () => {
    expect(cardinal8ToRotationDeg(8)).toBe(0);
  });
});

// =============================================================================
// velocityVectorEndpoint — heading × velocity × scale
// =============================================================================

describe('velocityVectorEndpoint', () => {
  // Tolerance for floating-point comparison (±0.001).
  const TOLERANCE = 0.001;

  it('velocity 0 always returns (0,0) regardless of heading', () => {
    const result = velocityVectorEndpoint(0, 0);
    expect(result.x).toBeCloseTo(0, 3);
    expect(result.y).toBeCloseTo(0, 3);
  });

  it('heading North (0°), velocity 1 → (x≈0, y≈−4) with default 4px/unit scale', () => {
    // North in SVG: x=0, y=−length (up). length = 1 × 4 = 4.
    const { x, y } = velocityVectorEndpoint(0, 1);
    expect(Math.abs(x)).toBeLessThan(TOLERANCE);
    expect(y).toBeCloseTo(-4, 3);
  });

  it('heading East (90°), velocity 1 → (x≈4, y≈0)', () => {
    const { x, y } = velocityVectorEndpoint(90, 1);
    expect(x).toBeCloseTo(4, 3);
    expect(Math.abs(y)).toBeLessThan(TOLERANCE);
  });

  it('heading South (180°), velocity 1 → (x≈0, y≈4)', () => {
    const { x, y } = velocityVectorEndpoint(180, 1);
    expect(Math.abs(x)).toBeLessThan(TOLERANCE);
    expect(y).toBeCloseTo(4, 3);
  });

  it('heading West (270°), velocity 1 → (x≈−4, y≈0)', () => {
    const { x, y } = velocityVectorEndpoint(270, 1);
    expect(x).toBeCloseTo(-4, 3);
    expect(Math.abs(y)).toBeLessThan(TOLERANCE);
  });

  it('velocity 6 scales the vector length by 6', () => {
    // North heading: y should be −6 × scale (default 4 → −24).
    const { x, y } = velocityVectorEndpoint(0, 6);
    expect(Math.abs(x)).toBeLessThan(TOLERANCE);
    expect(y).toBeCloseTo(-24, 3);
  });

  it('custom pixelsPerUnit scales correctly', () => {
    // heading North, velocity 1, scale 10 → y = −10.
    const { x, y } = velocityVectorEndpoint(0, 1, 10);
    expect(Math.abs(x)).toBeLessThan(TOLERANCE);
    expect(y).toBeCloseTo(-10, 3);
  });

  it('heading NE (45°), velocity 1 → x and y are equal in magnitude, positive x, negative y', () => {
    // NE: 45° clockwise from North → sin(45°−90°) has components x>0, y<0.
    const { x, y } = velocityVectorEndpoint(45, 1);
    // x and y should be equal magnitude (sin = cos at 45°).
    expect(Math.abs(Math.abs(x) - Math.abs(y))).toBeLessThan(TOLERANCE);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeLessThan(0);
  });
});

// =============================================================================
// Label array integrity checks
// =============================================================================

describe('HEX6_LABELS', () => {
  it('contains exactly 6 entries', () => {
    expect(HEX6_LABELS).toHaveLength(6);
  });

  it('starts with N and ends with NW (clockwise 6-hex order)', () => {
    expect(HEX6_LABELS[0]).toBe('N');
    expect(HEX6_LABELS[5]).toBe('NW');
  });
});
