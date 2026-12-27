import { describe, expect, it } from '@jest/globals';

import { calculatePilotWoundModifier } from './toHit.test-helpers';

describe('calculatePilotWoundModifier', () => {
  it('should return null for 0 wounds', () => {
    expect(calculatePilotWoundModifier(0)).toBeNull();
  });

  it('should return null for negative wounds', () => {
    expect(calculatePilotWoundModifier(-1)).toBeNull();
  });

  it('should return +1 for 1 wound', () => {
    const mod = calculatePilotWoundModifier(1);
    expect(mod?.value).toBe(1);
    expect(mod?.source).toBe('other');
  });

  it('should return +5 for 5 wounds', () => {
    const mod = calculatePilotWoundModifier(5);
    expect(mod?.value).toBe(5);
  });

  it('should include wound count in description', () => {
    const mod = calculatePilotWoundModifier(2);
    expect(mod?.description).toContain('2');
    expect(mod?.name).toBe('Pilot Wounds');
  });
});
