import { MovementType } from '@/types/gameplay';

import {
  resolveIndirectFire,
  resolveIndirectFireWithSemiGuided,
} from '../indirectFire';
import {
  resolveSemiGuidedLRM,
  type ISemiGuidedContext,
} from '../indirectFireSemiGuided';
import { makeRequest, makeSpotter } from './indirectFire.test-helpers';

// =============================================================================
// 15.1: LRM Indirect Fire Mode
// =============================================================================

describe('Indirect Fire To-Hit Penalty', () => {
  it('should apply +1 penalty with stationary spotter', () => {
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [
          makeSpotter({ movementType: MovementType.Stationary }),
        ],
      }),
    );
    expect(result.permitted).toBe(true);
    expect(result.isIndirect).toBe(true);
    expect(result.toHitPenalty).toBe(1);
    expect(result.spotterWalked).toBe(false);
    expect(result.spotterAttackedThisTurn).toBe(false);
  });

  it('should apply +2 penalty with walking spotter', () => {
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [makeSpotter({ movementType: MovementType.Walk })],
      }),
    );
    expect(result.permitted).toBe(true);
    expect(result.isIndirect).toBe(true);
    expect(result.toHitPenalty).toBe(2);
    expect(result.spotterWalked).toBe(true);
  });

  it('should prefer stationary spotter for lower penalty', () => {
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [
          makeSpotter({
            entityId: 'walker',
            movementType: MovementType.Walk,
            position: { q: 3, r: 1 },
          }),
          makeSpotter({
            entityId: 'stander',
            movementType: MovementType.Stationary,
            position: { q: 3, r: -1 },
          }),
        ],
      }),
    );
    expect(result.toHitPenalty).toBe(1);
    expect(result.spotterWalked).toBe(false);
    expect(result.spotter!.entityId).toBe('stander');
  });
});

// =============================================================================
// 15.4: Semi-Guided LRM with TAG
// =============================================================================

describe('Semi-Guided LRM with TAG', () => {
  describe('resolveSemiGuidedLRM', () => {
    it('should activate semi-guided mode when TAG designated', () => {
      const context: ISemiGuidedContext = {
        weaponId: 'semi-guided-lrm-5',
        equipment: { isSemiGuided: true },
        targetStatus: { tagDesignated: true },
      };
      expect(resolveSemiGuidedLRM(context)).toBe(true);
    });

    it('should fall back to standard LRM when no TAG', () => {
      const context: ISemiGuidedContext = {
        weaponId: 'semi-guided-lrm-5',
        equipment: { isSemiGuided: true },
        targetStatus: { tagDesignated: false },
      };
      expect(resolveSemiGuidedLRM(context)).toBe(false);
    });

    it('should not activate semi-guided for non-semi-guided weapons', () => {
      const context: ISemiGuidedContext = {
        weaponId: 'lrm-15',
        equipment: { isSemiGuided: false },
        targetStatus: { tagDesignated: true },
      };
      expect(resolveSemiGuidedLRM(context)).toBe(false);
    });

    // TAGHandler.java:61-92 marks the target with no ECM check.
    it('should keep TAG active on a target under ECM', () => {
      const context: ISemiGuidedContext = {
        weaponId: 'semi-guided-lrm-5',
        equipment: { isSemiGuided: true },
        targetStatus: { tagDesignated: true, ecmProtected: true },
      };
      expect(resolveSemiGuidedLRM(context)).toBe(true);
    });

    it('should recognize isSemiGuided equipment flag even if weapon name differs', () => {
      const context: ISemiGuidedContext = {
        weaponId: 'custom-launcher',
        equipment: { isSemiGuided: true },
        targetStatus: { tagDesignated: true },
      };
      expect(resolveSemiGuidedLRM(context)).toBe(true);
    });
  });

  describe('resolveIndirectFireWithSemiGuided', () => {
    const semiGuidedContext: ISemiGuidedContext = {
      weaponId: 'semi-guided-lrm-5',
      equipment: { isSemiGuided: true },
      targetStatus: { tagDesignated: true },
    };

    it('should reduce the base indirect penalty when TAG active on semi-guided LRM', () => {
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({ weaponId: 'semi-guided-lrm-5' }),
        semiGuidedContext,
      );
      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.toHitPenalty).toBe(0);
    });

    // Audit C-6: MegaMek ComputeToHit.java L1524-1535 — semi-guided ammo at a
    // TAG-designated target takes -1 (cancelling the +1 indirect base) AND the
    // spotter movement/attacked branch is the else-if, skipped entirely. Net
    // indirect contribution is 0 regardless of spotter state — NOT the
    // composed total minus 1 that the pre-fix code produced.
    it('skips spotter movement modifiers entirely when TAG is active (net 0 with a moved spotter)', () => {
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({
          weaponId: 'semi-guided-lrm-5',
          spotterCandidates: [makeSpotter({ movementType: MovementType.Walk })],
        }),
        semiGuidedContext,
      );

      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.toHitPenalty).toBe(0);
      expect(result.spotterWalked).toBe(true);
    });

    it('skips the spotter-attacked modifier when TAG is active (net 0 with a moved, attacking spotter)', () => {
      // Audit C-6: same else-if skip covers the +1 spotter-attacking modifier.
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({
          weaponId: 'semi-guided-lrm-5',
          spotterCandidates: [
            makeSpotter({
              movementType: MovementType.Walk,
              attackedThisTurn: true,
            }),
          ],
        }),
        semiGuidedContext,
      );

      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.toHitPenalty).toBe(0);
    });

    it('should permit semi-guided TAG indirect fire when no LOS spotter is available', () => {
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({
          weaponId: 'semi-guided-lrm-5',
          spotterCandidates: [],
        }),
        semiGuidedContext,
      );
      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.basis).toBe('semi-guided-tag');
      expect(result.spotter).toBeUndefined();
      expect(result.toHitPenalty).toBe(0);
    });

    it('should permit semi-guided TAG fire without a spotter at a target under ECM', () => {
      const ecmContext: ISemiGuidedContext = {
        weaponId: 'semi-guided-lrm-5',
        equipment: { isSemiGuided: true },
        targetStatus: { tagDesignated: true, ecmProtected: true },
      };
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({
          weaponId: 'semi-guided-lrm-5',
          spotterCandidates: [],
        }),
        ecmContext,
      );
      expect(result.permitted).toBe(true);
      expect(result.basis).toBe('semi-guided-tag');
    });

    it('should keep indirect penalty when TAG not active', () => {
      const untaggedContext: ISemiGuidedContext = {
        weaponId: 'semi-guided-lrm-5',
        equipment: { isSemiGuided: true },
        targetStatus: { tagDesignated: false },
      };
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({ weaponId: 'semi-guided-lrm-5' }),
        untaggedContext,
      );
      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.toHitPenalty).toBe(1);
    });

    it('should work as basic indirect fire when no semi-guided context', () => {
      const result = resolveIndirectFireWithSemiGuided(makeRequest());
      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.toHitPenalty).toBe(1);
    });

    it('should pass through direct fire unmodified', () => {
      const result = resolveIndirectFireWithSemiGuided(
        makeRequest({ attackerHasLOS: true }),
      );
      expect(result.isIndirect).toBe(false);
      expect(result.toHitPenalty).toBe(0);
    });
  });
});
