import {
  formatTonnage,
  roundTonnage,
  tonnageDifference,
  toTonnageHundredths,
} from '../tonnage';

describe('construction decisions use whole hundredths of a ton', () => {
  test.each([
    [0.1 + 0.2, 30],
    [0.004999, 0],
    [0.005, 1],
    [1.005, 101],
    [2.675, 268],
    [-1.005, -101],
    [0.015 - 0.01, 1],
    [0.29 * 100, 2900],
    [4.999, 500],
    [50.250001, 5025],
    [50.254999, 5025],
    [50.255, 5026],
    [250000.255, 25000026],
    [11799.397435897437, 1179940],
    [11799.397435897436, 1179940],
  ])(
    'represents %s t as %s hundredths, including decimal ties',
    (input, units) => {
      expect(toTonnageHundredths(input)).toBe(units);
      expect(roundTonnage(input)).toBe(units / 100);
      expect(roundTonnage(roundTonnage(input))).toBe(units / 100);
    },
  );

  test.each([50, 70, 100, 180])(
    'keeps a decimal midpoint after %i small contributions',
    (count) => {
      const total = Array.from({ length: count }, () => 0.1).reduce(
        (sum, n) => sum + n,
        0,
      );
      expect(toTonnageHundredths(total + 0.005)).toBe(count * 10 + 1);
      expect(toTonnageHundredths(-total - 0.005)).toBe(-count * 10 - 1);
      expect(toTonnageHundredths(total + 0.0049999)).toBe(count * 10);
    },
  );

  test('subtracts the same rounded operands the user sees', () => {
    expect(tonnageDifference(0.3, 0.1 + 0.2)).toBe(0);
    expect(tonnageDifference(50.004, 50.005)).toBe(-0.01);
    expect(tonnageDifference(50.005, 50.014)).toBe(0);
    expect(tonnageDifference(250000.25, 250000.26)).toBe(-0.01);
    expect(tonnageDifference(1.13, 1.14)).toBe(-0.01);
  });

  test('never emits negative zero or excess decimals', () => {
    expect(roundTonnage(-0.0049)).toBe(0);
    expect(roundTonnage(-0)).toBe(0);
    expect(formatTonnage(-0.0000001, 1)).toBe('0.0');
    expect(formatTonnage(250000.255, 1)).toBe('250000.26');
    expect(formatTonnage(1.2345)).toBe('1.23');
    expect(formatTonnage(1, 2)).toBe('1.00');
    expect(formatTonnage(-0.015)).toBe('-0.02');
    expect(formatTonnage(1.1 + 0.2)).toBe('1.3');
  });

  test.each([NaN, Infinity, -Infinity, Number.MAX_VALUE])(
    'rejects unusable value %s',
    (value) => {
      expect(toTonnageHundredths(value)).toBeUndefined();
      expect(roundTonnage(value)).toBeNaN();
      expect(tonnageDifference(value, 0)).toBeNaN();
      expect(tonnageDifference(0, value)).toBeNaN();
      expect(formatTonnage(value)).toBe('—');
    },
  );

  test('all design balances within one hundredth of the cap are consistent at very different scales', () => {
    const errors: number[] = [];
    for (const cap of [0.4, 0.75, 1.5, 2, 50, 200, 8200, 250000, 2500000]) {
      for (const sign of [-1, 1]) {
        for (const [grams, expected] of [
          [1, 0],
          [4999, 0],
          [5001, 1],
          [10000, 1],
        ]) {
          const result = tonnageDifference(
            cap + (sign * grams) / 1_000_000,
            cap,
          );
          if (result !== (expected * sign) / 100 || Object.is(result, -0))
            errors.push(result);
        }
      }
    }
    expect(errors).toEqual([]);
  });
});
