import {
  getAmmoExplosionTN,
  getHeatMovementPenalty,
  getHeatToHitModifier,
} from '@/constants/heat';

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

describe('Heat System Constants', () => {
  describe('getAmmoExplosionTN', () => {
    it('returns 0 below heat 19', () => {
      expect(getAmmoExplosionTN(0)).toBe(0);
      expect(getAmmoExplosionTN(18)).toBe(0);
    });

    it('returns TN 4 at heat 19-22', () => {
      expect(getAmmoExplosionTN(19)).toBe(4);
      expect(getAmmoExplosionTN(20)).toBe(4);
      expect(getAmmoExplosionTN(22)).toBe(4);
    });

    it('applies Hot Dog SPA target-number modifier', () => {
      expect(getAmmoExplosionTN(19, -1)).toBe(3);
      expect(getAmmoExplosionTN(23, -1)).toBe(5);
      expect(getAmmoExplosionTN(28, -1)).toBe(7);
    });

    it('returns TN 6 at heat 23-27', () => {
      expect(getAmmoExplosionTN(23)).toBe(6);
      expect(getAmmoExplosionTN(25)).toBe(6);
      expect(getAmmoExplosionTN(27)).toBe(6);
    });

    it('returns TN 8 at heat 28-29', () => {
      expect(getAmmoExplosionTN(28)).toBe(8);
      expect(getAmmoExplosionTN(29)).toBe(8);
    });

    // MegaMek 48fcb2f64 HeatResolver.java:805-806: the standard scale still
    // rolls against 8 at heat 30+; there is no automatic explosion.
    it('still rolls against 8 at heat 30+ on the standard scale', () => {
      expect(getAmmoExplosionTN(30)).toBe(8);
      expect(getAmmoExplosionTN(35)).toBe(8);
    });
  });

  describe('getHeatMovementPenalty', () => {
    it('returns 0 below heat 5', () => {
      expect(getHeatMovementPenalty(0)).toBe(0);
      expect(getHeatMovementPenalty(4)).toBe(0);
    });

    it('applies floor(heat/5) formula', () => {
      expect(getHeatMovementPenalty(5)).toBe(1);
      expect(getHeatMovementPenalty(9)).toBe(1);
      expect(getHeatMovementPenalty(10)).toBe(2);
      expect(getHeatMovementPenalty(14)).toBe(2);
      expect(getHeatMovementPenalty(15)).toBe(3);
      expect(getHeatMovementPenalty(20)).toBe(4);
      expect(getHeatMovementPenalty(25)).toBe(5);
      expect(getHeatMovementPenalty(29)).toBe(5);
      expect(getHeatMovementPenalty(30)).toBe(6);
    });
  });

  describe('getHeatToHitModifier', () => {
    it('returns correct modifiers at boundary values', () => {
      expect(getHeatToHitModifier(0)).toBe(0);
      expect(getHeatToHitModifier(7)).toBe(0);
      expect(getHeatToHitModifier(8)).toBe(1);
      expect(getHeatToHitModifier(12)).toBe(1);
      expect(getHeatToHitModifier(13)).toBe(2);
      expect(getHeatToHitModifier(16)).toBe(2);
      expect(getHeatToHitModifier(17)).toBe(3);
      expect(getHeatToHitModifier(23)).toBe(3);
      expect(getHeatToHitModifier(24)).toBe(4);
      expect(getHeatToHitModifier(30)).toBe(4);
    });
  });
});
