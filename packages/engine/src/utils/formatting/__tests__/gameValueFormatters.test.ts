/**
 * Game Value Formatters Tests
 */

import { formatTons } from '../gameValueFormatters';

describe('gameValueFormatters', () => {
  it.each([20, 50, 100, 200])(
    'formats a whole-ton unit size %s without decimals',
    (tons) => {
      expect(formatTons(tons, 0)).toBe(`${tons} t`);
    },
  );
  it.each<[number, string]>([
    [0, '0.0 t'],
    [1, '1.0 t'],
    [0.5, '0.5 t'],
    [19, '19.0 t'],
    [100, '100.0 t'],
    [12.25, '12.25 t'],
    [12.005, '12.01 t'],
    [-0.001, '0.0 t'],
    [0.1 + 0.2, '0.3 t'],
  ])('formats %s tons for the customizer', (tons, expected) => {
    expect(formatTons(tons)).toBe(expected);
  });
  it('uses at most two decimals, when asked for more', () => {
    expect(formatTons(0.014, 3)).toBe('0.01 t');
  });
});
