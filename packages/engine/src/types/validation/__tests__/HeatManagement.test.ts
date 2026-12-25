/**
 * Heat Management Tests
 *
 * TSM activation of `HeatManagement.ts`. The heat
 * thresholds themselves are tested in `constants/__tests__/heat.test.ts`.
 */

import {
  TSM_ACTIVATION_THRESHOLD,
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
