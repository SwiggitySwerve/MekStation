import { ceilComponentTons } from '@/utils/physical/weightUtils';

import {
  constructionAllocation,
  roundStandardConstructionMass,
} from '../roundedMass';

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

// Local decisions use hundredths once on the sum, independently from the native final ceiling.
describe('local final charge and native reference stay independent', () => {
  it.each([
    [0.0005, 0, 0.5],
    [0.1 + 0.2 + 0.2, 0.5, 0.5],
    [49.75, 49.75, 50],
    [50.001, 50, 50.5],
    [50.004999, 50, 50.5],
    [50.005, 50.01, 50.5],
    [50.25, 50.25, 50.5],
    [44999.428571428565, 44999.43, 44999.5],
    [250000.004, 250000, 250000.5],
  ])('charges %s t at the intended boundary', (exact, local, native) => {
    expect(constructionAllocation(exact)).toBe(local);
    expect(roundStandardConstructionMass(exact)).toBe(native);
  });
  it.each([NaN, -0.0001, Number.MAX_VALUE, Infinity])(
    'does not turn invalid %s into zero',
    (invalid) => {
      expect(constructionAllocation(invalid)).toBeNaN();
    },
  );
});

// MegaMek 48fcb2f64, RoundWeight.java:55–60,118–121.
describe('component ceilings after gram rounding', () => {
  it('never promotes exact kilograms during the conversion back from integer grams', () => {
    const promoted = [];
    for (let kilograms = 1; kilograms <= 20000; kilograms++) {
      const exact = kilograms / 1000;
      if (ceilComponentTons(exact, 'kilogram') !== exact)
        promoted.push(kilograms);
    }
    expect(promoted.slice(0, 5)).toEqual([]);
    expect(ceilComponentTons(2.007001, 'kilogram')).toBe(2.008);
  });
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
