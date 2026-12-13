import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { roundStandardConstructionMass } from '../roundedMass';

// MegaMek 48fcb2f64, TestEntity.java:339–341,355–357,993–1003.
// The unit capture suites cover family selection and real equipment sums.
describe('standard final construction mass (tons)', () => {
  test.each([
    [0, 0],
    [-0, 0],
    [0.0004, 0],
    [0.0005, 0.5],
    [0.5, 0.5],
    // Both Java and JS represent 0.5005 * 1000 just below the half-kilo tie.
    [0.5005, 0.5],
    [0.5006, 1],
    [49.1 + 0.2 + 0.2, 49.5],
    [49.5005, 50],
    [49.75, 50],
    [50 + 1e-14, 50],
    [50.0004, 50],
    [50.0005, 50.5],
    [50.25, 50.5],
    [100.0005, 100.5],
  ])('rounds %s to %s', (exact, expected) => {
    expect(roundStandardConstructionMass(exact)).toBe(expected);
  });

  test.each([NaN, Infinity, -Infinity, -0.001, Number.MAX_VALUE])(
    'does not certify %s as zero',
    (invalid) => expect(roundStandardConstructionMass(invalid)).toBeNaN(),
  );
});

// MegaMek 48fcb2f64, RoundWeight.java:55?60,118?121.
describe('component ceilings after gram rounding', () => {
  it.each([
    [0.075 * 0.75, 'kilogram', 0.057],
    [0.14 * 0.4, 'kilogram', 0.056],
    [0.05600049, 'kilogram', 0.056],
    [0.05600051, 'kilogram', 0.057],
    [0.50000049, 'half-ton', 0.5],
    [0.50000051, 'half-ton', 1],
    [1.00000049, 'ton', 1],
    [1.00000051, 'ton', 2],
  ] as const)('rounds %s up by %s', (weight, increment, result) => {
    expect(ceilComponentTons(weight, increment)).toBe(result);
  });
});
