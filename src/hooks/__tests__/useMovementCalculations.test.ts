/**
 * Tests for useMovementCalculations hook
 */

import { renderHook } from '@testing-library/react';

import {
  useMovementCalculations,
  getEnhancementOptions,
} from '@/hooks/useMovementCalculations';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { calculateEngineRating } from '@/utils/construction/engineCalculations';
import {
  getWalkMPRange,
  MAX_ENGINE_RATING,
  MIN_ENGINE_RATING,
} from '@/utils/construction/mechWalkRange';
import { JumpJetType } from '@/utils/construction/movementCalculations';

describe('useMovementCalculations', () => {
  describe('pure functions', () => {
    describe('getWalkMPRange', () => {
      it('returns correct range for 20-ton mech', () => {
        const range = getWalkMPRange(20);
        // Min: ceil(10/20) = 1, Max: min(12, floor(500/20)) = 12
        expect(range.min).toBe(1);
        expect(range.max).toBe(12);
      });

      it('returns correct range for 100-ton mech', () => {
        const range = getWalkMPRange(100);
        // Min: ceil(10/100) = 1, Max: min(12, floor(500/100)) = 5
        expect(range.min).toBe(1);
        expect(range.max).toBe(5);
      });

      it('returns correct range for 50-ton mech', () => {
        const range = getWalkMPRange(50);
        // Min: ceil(10/50) = 1, Max: min(12, floor(500/50)) = 10
        expect(range.min).toBe(1);
        expect(range.max).toBe(10);
      });

      // A primitive cockpit needs walk x tonnage x 1.2 rounded up to five (MegaMekLab 62bf193
      // BMStructureTab.java:618-622); MegaMekLab refuses a speed whose engine exceeds the
      // maximum (:626-632), so the spinner stops at the top walk the 500 cap allows.
      it.each([
        // [tonnage, standard max, primitive max]
        [100, 5, 4], // primitive walk 5 would need 600
        [70, 7, 5], // 505 at walk 6
        [50, 10, 8], // 540 at walk 9
        [35, 12, 11], // 505 at walk 12
        [20, 12, 12], // 288 at walk 12: the walk cap binds first
      ])(
        '%i t: standard max walk %i, primitive max walk %i',
        (tonnage, standardMax, primitiveMax) => {
          expect(getWalkMPRange(tonnage).max).toBe(standardMax);
          expect(getWalkMPRange(tonnage, 'Standard').max).toBe(standardMax);
          expect(getWalkMPRange(tonnage, 'Primitive').max).toBe(primitiveMax);
          expect(getWalkMPRange(tonnage, 'Primitive Industrial').max).toBe(
            primitiveMax,
          );
        },
      );

      it.each(['Standard', 'Primitive', 'Primitive Industrial'])(
        'never sizes a %s engine above the cap at the top walk (20-100 t)',
        (cockpitType) => {
          for (let tonnage = 20; tonnage <= 100; tonnage += 5) {
            const { max } = getWalkMPRange(tonnage, cockpitType);
            expect(
              calculateEngineRating(tonnage, max, cockpitType),
            ).toBeLessThanOrEqual(MAX_ENGINE_RATING);
            if (max < 12) {
              expect(
                calculateEngineRating(tonnage, max + 1, cockpitType),
              ).toBeGreaterThan(MAX_ENGINE_RATING);
            }
          }
        },
      );
    });

    describe('getEnhancementOptions', () => {
      it('returns all enhancement options', () => {
        const options = getEnhancementOptions();
        expect(options).toHaveLength(3);
        expect(options[0].value).toBeNull();
        expect(options[1].value).toBe(MovementEnhancementType.MASC);
        expect(options[2].value).toBe(MovementEnhancementType.TSM);
      });
    });
  });

  describe('hook', () => {
    it('calculates walk and run MP correctly', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 50,
          engineRating: 200,
          jumpMP: 0,
          jumpJetType: JumpJetType.STANDARD,
          enhancement: null,
        }),
      );

      expect(result.current.walkMP).toBe(4);
      expect(result.current.runMP).toBe(6);
    });

    it('calculates walk MP range correctly', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 100,
          engineRating: 300,
          jumpMP: 0,
          jumpJetType: JumpJetType.STANDARD,
          enhancement: null,
        }),
      );

      expect(result.current.walkMPRange.min).toBe(1);
      expect(result.current.walkMPRange.max).toBe(5);
    });

    it('detects max engine rating', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 50,
          engineRating: MAX_ENGINE_RATING,
          jumpMP: 0,
          jumpJetType: JumpJetType.STANDARD,
          enhancement: null,
        }),
      );

      expect(result.current.isAtMaxEngineRating).toBe(true);
    });

    it('calculates max jump MP for standard jets (equals walk)', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 50,
          engineRating: 200, // Walk 4
          jumpMP: 0,
          jumpJetType: JumpJetType.STANDARD,
          enhancement: null,
        }),
      );

      expect(result.current.maxJumpMP).toBe(4); // Equals walk
    });

    it('calculates max jump MP for improved jets (equals run)', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 50,
          engineRating: 200, // Walk 4, Run 6
          jumpMP: 0,
          jumpJetType: JumpJetType.IMPROVED,
          enhancement: null,
        }),
      );

      expect(result.current.maxJumpMP).toBe(6); // Equals run
    });

    it('returns undefined maxRunMP when no enhancement', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 50,
          engineRating: 200,
          jumpMP: 0,
          jumpJetType: JumpJetType.STANDARD,
          enhancement: null,
        }),
      );

      expect(result.current.maxRunMP).toBeUndefined();
    });

    it('calculates enhanced max run MP with MASC', () => {
      const { result } = renderHook(() =>
        useMovementCalculations({
          tonnage: 50,
          engineRating: 200, // Walk 4
          jumpMP: 0,
          jumpJetType: JumpJetType.STANDARD,
          enhancement: MovementEnhancementType.MASC,
        }),
      );

      // MASC: Sprint = Walk × 2 = 8
      expect(result.current.maxRunMP).toBe(8);
    });

    describe('helper functions', () => {
      it('clampWalkMP clamps to valid range', () => {
        const { result } = renderHook(() =>
          useMovementCalculations({
            tonnage: 100,
            engineRating: 300,
            jumpMP: 0,
            jumpJetType: JumpJetType.STANDARD,
            enhancement: null,
          }),
        );

        // Range for 100t is 1-5
        expect(result.current.clampWalkMP(0)).toBe(1);
        expect(result.current.clampWalkMP(10)).toBe(5);
        expect(result.current.clampWalkMP(3)).toBe(3);
      });

      it('clampJumpMP clamps to valid range', () => {
        const { result } = renderHook(() =>
          useMovementCalculations({
            tonnage: 50,
            engineRating: 200, // Walk 4
            jumpMP: 0,
            jumpJetType: JumpJetType.STANDARD,
            enhancement: null,
          }),
        );

        // Max jump for walk 4 with standard jets is 4
        expect(result.current.clampJumpMP(-1)).toBe(0);
        expect(result.current.clampJumpMP(10)).toBe(4);
        expect(result.current.clampJumpMP(2)).toBe(2);
      });

      it('getEngineRatingForWalkMP calculates correctly', () => {
        const { result } = renderHook(() =>
          useMovementCalculations({
            tonnage: 50,
            engineRating: 200,
            jumpMP: 0,
            jumpJetType: JumpJetType.STANDARD,
            enhancement: null,
          }),
        );

        expect(result.current.getEngineRatingForWalkMP(4)).toBe(200);
        expect(result.current.getEngineRatingForWalkMP(6)).toBe(300);
      });

      // MegaMekLab 62bf193 BMStructureTab.walkChanged (:1512-1513) sizes the engine with
      // recalculateEngineRating (:618-622): walk x tonnage, x 1.2 rounded up to five for a
      // primitive cockpit. MegaMek 48fcb2f64 Mek.java:1720-1734 reads 300 back as walk 5.
      it.each(['Primitive', 'Primitive Industrial'])(
        'getEngineRatingForWalkMP sizes a %s cockpit so the walk reads back',
        (cockpitType) => {
          const { result } = renderHook(() =>
            useMovementCalculations({
              tonnage: 50,
              engineRating: 240,
              cockpitType,
              jumpMP: 0,
              jumpJetType: JumpJetType.STANDARD,
              enhancement: null,
            }),
          );

          expect(result.current.walkMP).toBe(4);
          const rating = result.current.getEngineRatingForWalkMP(5);
          expect(rating).toBe(300);
          const { result: after } = renderHook(() =>
            useMovementCalculations({
              tonnage: 50,
              engineRating: rating,
              cockpitType,
              jumpMP: 0,
              jumpJetType: JumpJetType.STANDARD,
              enhancement: null,
            }),
          );
          expect(after.current.walkMP).toBe(5);
        },
      );

      it('caps the walk spinner for a primitive 100 t mech at the 500 engine limit', () => {
        const { result } = renderHook(() =>
          useMovementCalculations({
            tonnage: 100,
            engineRating: 360,
            cockpitType: 'Primitive',
            jumpMP: 0,
            jumpJetType: JumpJetType.STANDARD,
            enhancement: null,
          }),
        );

        expect(result.current.walkMPRange.max).toBe(4);
        expect(result.current.clampWalkMP(5)).toBe(4);
        expect(
          result.current.getEngineRatingForWalkMP(
            result.current.clampWalkMP(5),
          ),
        ).toBe(480);
      });
    });
  });

  describe('constants', () => {
    it('exports correct engine rating limits', () => {
      // MegaMek 48fcb2f64 Engine.java:255: ratings run to 500.
      expect(MAX_ENGINE_RATING).toBe(500);
      expect(MIN_ENGINE_RATING).toBe(10);
    });
  });
});
