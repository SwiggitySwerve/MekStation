import { isIndirectFireCapable, resolveIndirectFire } from '../indirectFire';
import { makeRequest } from './indirectFire.test-helpers';

// =============================================================================
// 15.1: LRM Indirect Fire Mode
// =============================================================================

describe('LRM Indirect Fire Mode', () => {
  describe('isIndirectFireCapable', () => {
    it('should allow LRM weapons to fire indirectly', () => {
      expect(isIndirectFireCapable('lrm-5')).toBe(true);
      expect(isIndirectFireCapable('lrm-10')).toBe(true);
      expect(isIndirectFireCapable('lrm-15')).toBe(true);
      expect(isIndirectFireCapable('lrm-20')).toBe(true);
    });

    it('should allow clan LRM variants', () => {
      expect(isIndirectFireCapable('clan-lrm-5')).toBe(true);
      expect(isIndirectFireCapable('clan-lrm-20')).toBe(true);
    });

    it('should allow semi-guided LRM variants', () => {
      expect(isIndirectFireCapable('semi-guided-lrm-5')).toBe(true);
      expect(isIndirectFireCapable('sg-lrm-10')).toBe(true);
    });

    it('should reject non-LRM weapons', () => {
      expect(isIndirectFireCapable('ac-10')).toBe(false);
      expect(isIndirectFireCapable('medium-laser')).toBe(false);
      expect(isIndirectFireCapable('ppc')).toBe(false);
      expect(isIndirectFireCapable('srm-6')).toBe(false);
      expect(isIndirectFireCapable('mrm-30')).toBe(false);
    });

    it('should reject streak LRM (not indirect capable)', () => {
      expect(isIndirectFireCapable('streak-lrm-10')).toBe(false);
    });
  });

  describe('resolveIndirectFire', () => {
    it('should allow direct fire when attacker has LOS', () => {
      const result = resolveIndirectFire(makeRequest({ attackerHasLOS: true }));
      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(false);
      expect(result.toHitPenalty).toBe(0);
    });

    it('should allow indirect fire with valid spotter when LOS blocked', () => {
      const result = resolveIndirectFire(makeRequest());
      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.spotter).toBeDefined();
      expect(result.spotter!.entityId).toBe('spotter-1');
    });

    it('should reject indirect fire from airborne attackers', () => {
      const result = resolveIndirectFire(
        makeRequest({ attackerAirborne: true }),
      );
      expect(result.permitted).toBe(false);
      expect(result.isIndirect).toBe(false);
      expect(result.reason).toBe('Airborne units cannot use indirect fire');
    });

    it('should reject indirect fire when no spotter available', () => {
      const result = resolveIndirectFire(
        makeRequest({ spotterCandidates: [] }),
      );
      expect(result.permitted).toBe(false);
      expect(result.reason).toContain('No friendly unit');
    });

    it('should reject indirect fire for non-LRM weapons', () => {
      const result = resolveIndirectFire(
        makeRequest({ weaponId: 'medium-laser' }),
      );
      expect(result.permitted).toBe(false);
      expect(result.reason).toContain('not capable of indirect fire');
    });
  });
});
