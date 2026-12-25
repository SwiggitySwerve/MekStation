import {
  ENGINE_HIT_HEAT,
  getMaxTechHeatCriticalDamageAvoidTN,
  getPilotHeatDamage,
  getMaxTechPilotHeatDamageAvoidTN,
} from '@/constants/heat';

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

describe('Heat System Constants', () => {
  describe('getPilotHeatDamage', () => {
    it('returns 0 with functional life support at any heat', () => {
      expect(getPilotHeatDamage(30, 0)).toBe(0);
    });

    it('returns 0 below heat 15 with damaged life support', () => {
      expect(getPilotHeatDamage(14, 1)).toBe(0);
    });

    it('returns 1 at heat 15-24 with damaged life support', () => {
      expect(getPilotHeatDamage(15, 1)).toBe(1);
      expect(getPilotHeatDamage(20, 1)).toBe(1);
      expect(getPilotHeatDamage(24, 2)).toBe(1);
    });

    it('returns 2 at heat 25+ with damaged life support', () => {
      expect(getPilotHeatDamage(25, 1)).toBe(2);
      expect(getPilotHeatDamage(30, 2)).toBe(2);
    });
  });

  describe('getMaxTechPilotHeatDamageAvoidTN', () => {
    it('tracks optional MaxTech high-heat pilot damage avoidance TNs', () => {
      expect(getMaxTechPilotHeatDamageAvoidTN(31)).toBe(0);
      expect(getMaxTechPilotHeatDamageAvoidTN(32)).toBe(8);
      expect(getMaxTechPilotHeatDamageAvoidTN(39)).toBe(10);
      expect(getMaxTechPilotHeatDamageAvoidTN(47)).toBe(12);
    });

    it('applies Hot Dog-style target-number relief without shifting default heat damage thresholds', () => {
      expect(getMaxTechPilotHeatDamageAvoidTN(32, -1)).toBe(7);
      expect(getMaxTechPilotHeatDamageAvoidTN(39, -1)).toBe(9);
      expect(getMaxTechPilotHeatDamageAvoidTN(47, -1)).toBe(11);
      expect(getPilotHeatDamage(15, 1)).toBe(1);
      expect(getPilotHeatDamage(25, 1)).toBe(2);
    });
  });

  describe('getMaxTechHeatCriticalDamageAvoidTN', () => {
    it('tracks optional MaxTech critical damage avoidance TNs', () => {
      expect(getMaxTechHeatCriticalDamageAvoidTN(35)).toBe(0);
      expect(getMaxTechHeatCriticalDamageAvoidTN(36)).toBe(8);
      expect(getMaxTechHeatCriticalDamageAvoidTN(43)).toBe(8);
      expect(getMaxTechHeatCriticalDamageAvoidTN(44)).toBe(10);
    });

    it('applies Hot Dog-style target-number relief', () => {
      expect(getMaxTechHeatCriticalDamageAvoidTN(36, -1)).toBe(7);
      expect(getMaxTechHeatCriticalDamageAvoidTN(44, -1)).toBe(9);
    });
  });

  describe('ENGINE_HIT_HEAT', () => {
    it('should be 5 heat per engine hit', () => {
      expect(ENGINE_HIT_HEAT).toBe(5);
    });
  });
});
