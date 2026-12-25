import { getShutdownTN, getStartupTN } from '@/constants/heat';

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

describe('startup system', () => {
  describe('getStartupTN formula', () => {
    it('matches shutdown TN for same heat level', () => {
      for (let heat = 14; heat < 30; heat++) {
        expect(getStartupTN(heat)).toBe(getShutdownTN(heat));
      }
    });
  });
});
