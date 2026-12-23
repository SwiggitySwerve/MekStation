/** The motive system damage table and what it costs. */

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  applyMotiveDamageToState,
  computeEffectiveMP,
  createMotiveDamageState,
  motiveDamageFromRoll,
  motiveRollModifierForMotionType,
} from '../motiveDamage';

describe('motiveDamage', () => {
  describe('table outcomes (task 4.2)', () => {
    const cases: {
      dice: readonly [number, number];
      severity: string;
      mp: number;
      immo: boolean;
    }[] = [
      { dice: [1, 1], severity: 'none', mp: 0, immo: false },
      { dice: [1, 2], severity: 'none', mp: 0, immo: false },
      { dice: [2, 2], severity: 'none', mp: 0, immo: false },
      { dice: [2, 3], severity: 'none', mp: 0, immo: false },
      { dice: [3, 3], severity: 'minor', mp: 0, immo: false },
      { dice: [3, 4], severity: 'minor', mp: 0, immo: false },
      { dice: [4, 4], severity: 'moderate', mp: 1, immo: false },
      { dice: [4, 5], severity: 'moderate', mp: 1, immo: false },
      { dice: [5, 5], severity: 'heavy', mp: 2, immo: false },
      { dice: [5, 6], severity: 'heavy', mp: 2, immo: false },
      { dice: [6, 6], severity: 'immobilized', mp: 0, immo: true },
    ];

    for (const c of cases) {
      it(`roll ${c.dice[0] + c.dice[1]} -> ${c.severity}`, () => {
        const r = motiveDamageFromRoll(c.dice, 0, 5);
        expect(r.severity).toBe(c.severity);
        expect(r.mpPenalty).toBe(c.mp);
        expect(r.immobilized).toBe(c.immo);
      });
    }
  });

  it.each([
    [1, 0],
    [2, 1],
    [5, 2],
    [6, 3],
  ])('heavy damage halves %i cruise MP by %i', (left, lost) => {
    expect(motiveDamageFromRoll([5, 5], 0, left).mpPenalty).toBe(lost);
  });

  describe('motive roll modifiers (task 5)', () => {
    it('maps motion types to MegaMek flat roll modifiers', () => {
      expect(motiveRollModifierForMotionType(GroundMotionType.TRACKED)).toBe(0);
      expect(motiveRollModifierForMotionType(GroundMotionType.WHEELED)).toBe(2);
      expect(motiveRollModifierForMotionType(GroundMotionType.HOVER)).toBe(3);
      expect(motiveRollModifierForMotionType(GroundMotionType.HYDROFOIL)).toBe(
        3,
      );
      expect(motiveRollModifierForMotionType(GroundMotionType.WIGE)).toBe(4);
      expect(motiveRollModifierForMotionType(GroundMotionType.NAVAL)).toBe(0);
    });

    it('applies flat modifiers before table lookup', () => {
      const modified = motiveDamageFromRoll([4, 5], 3, 5);
      expect(modified.roll).toBe(12);
      expect(modified.severity).toBe('immobilized');
      expect(modified.immobilized).toBe(true);
    });

    it('does not convert heavy results after table lookup', () => {
      const heavy = motiveDamageFromRoll([5, 5], 0, 5);
      expect(heavy.roll).toBe(10);
      expect(heavy.severity).toBe('heavy');
      expect(heavy.immobilized).toBe(false);
    });

    it('can move a no-effect raw roll into a minor result through modifiers', () => {
      const minor = motiveDamageFromRoll([2, 3], 2, 5);
      expect(minor.roll).toBe(7);
      expect(minor.severity).toBe('minor');
      expect(minor.mpPenalty).toBe(0);
    });
  });

  describe('state stacking (task 4.4)', () => {
    it('penalties accumulate across rolls', () => {
      let state = createMotiveDamageState(5);
      const r1 = motiveDamageFromRoll([3, 4], 0, 5);
      state = applyMotiveDamageToState(state, r1);
      expect(state.penaltyMP).toBe(0);

      const r2 = motiveDamageFromRoll([4, 5], 0, 5);
      state = applyMotiveDamageToState(state, r2);
      expect(state.penaltyMP).toBe(1);

      const r3 = motiveDamageFromRoll([5, 5], 0, 4);
      state = applyMotiveDamageToState(state, r3);
      expect(state.penaltyMP).toBe(3);
    });

    it('once immobilized, subsequent rolls are no-ops', () => {
      let state = createMotiveDamageState(5);
      state = applyMotiveDamageToState(
        state,
        motiveDamageFromRoll([6, 6], 0, 5),
      );
      expect(state.immobilized).toBe(true);

      state = applyMotiveDamageToState(
        state,
        motiveDamageFromRoll([3, 4], 0, 5),
      );
      expect(state.penaltyMP).toBe(0);
    });
  });

  describe('effective MP (spec scenario "motive penalty applies to flank MP")', () => {
    it('cruise 5, heavy damage -> cruise 3, flank ceil(3 * 1.5) = 5', () => {
      const state = applyMotiveDamageToState(
        createMotiveDamageState(5),
        motiveDamageFromRoll([5, 5], 0, 5),
      );
      const eff = computeEffectiveMP(state);
      expect(eff.cruiseMP).toBe(3);
      expect(eff.flankMP).toBe(5);
      expect(eff.immobilized).toBe(false);
    });

    it('cruise floor at 0 (not negative)', () => {
      const lost = { mpPenalty: 4, severity: 'heavy' } as const;
      const eff = computeEffectiveMP(
        applyMotiveDamageToState(createMotiveDamageState(3), lost),
      );
      expect(eff.cruiseMP).toBe(0);
      expect(eff.flankMP).toBe(0);
    });

    it('immobilized clamps cruise and flank to 0', () => {
      const state = applyMotiveDamageToState(
        createMotiveDamageState(6),
        motiveDamageFromRoll([6, 6], 0, 5),
      );
      const eff = computeEffectiveMP(state);
      expect(eff).toEqual({ cruiseMP: 0, flankMP: 0, immobilized: true });
    });
  });
});
