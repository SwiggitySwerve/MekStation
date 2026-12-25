/**
 * Heat Management Tests
 *
 * TSM activation and the movement penalty of `HeatManagement.ts`. The heat
 * thresholds themselves are tested in `constants/__tests__/heat.test.ts`.
 */

import {
  TSM_ACTIVATION_THRESHOLD,
  getHeatMovementPenalty,
  isTSMActive,
} from '@/types/validation/HeatManagement';

describe('TSM_ACTIVATION_THRESHOLD', () => {
  it('is 9', () => expect(TSM_ACTIVATION_THRESHOLD).toBe(9));
});

describe('isTSMActive', () => {
  it('is false below 9 heat', () => {
    expect(isTSMActive(0)).toBe(false);
    expect(isTSMActive(8)).toBe(false);
  });

  it('is true at 9+ heat', () => {
    expect(isTSMActive(9)).toBe(true);
    expect(isTSMActive(20)).toBe(true);
  });
});

describe('getHeatMovementPenalty (canonical floor(heat/5))', () => {
  it('returns 0 at low heat', () => {
    expect(getHeatMovementPenalty(0)).toBe(0);
    expect(getHeatMovementPenalty(4)).toBe(0);
  });

  it('returns canonical floor(heat/5) values', () => {
    expect(getHeatMovementPenalty(5)).toBe(1);
    expect(getHeatMovementPenalty(10)).toBe(2);
    expect(getHeatMovementPenalty(15)).toBe(3);
    expect(getHeatMovementPenalty(18)).toBe(3);
    expect(getHeatMovementPenalty(20)).toBe(4);
    expect(getHeatMovementPenalty(25)).toBe(5);
  });
});
