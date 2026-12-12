/**
 * Phase 2.1 independent examples: hull-down to-hit modifier for a BattleMech
 * target (audit docs/audits/2026-12-12-mekstation-direction.md, "Where the
 * app and reference differ", hull-down bullet).
 *
 * Source: MegaMek goalPin 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (config/reference-policy/derivation.json). No rulebook page was verified.
 *
 * - Hull-down is an optional Tactical Operations profile: the option
 *   `tacops_hull_down` defaults to false (GameOptions.java:282) and gates
 *   entering the posture (e.g. BipedMek.java:296). Once a Mek target IS
 *   hull-down the to-hit term itself is not option-gated.
 * - ComputeTerrainMods.java:287-291: a hull-down Mek (not a QuadVee in
 *   vehicle mode) adds +2 only when `los.getTargetCover() > COVER_NONE`.
 *   With no LOS/terrain cover the hull-down term is absent.
 *
 * Real callers: every weapon to-hit path builds the target through
 * `buildWeaponAttackTargetToHitState` (toHit/stateHydration.ts:125-155,
 * passing LOS `partialCover` and `unit.hullDown`) and reaches
 * `calculateToHit` -> `collectHeatAndTargetDefenseModifiers`
 * (toHit/calculate.ts:185-193): runner weaponAttackShotContext.ts:152,
 * session gameSessionCore.attackToHit.ts:114, projection
 * combatProjection.toHit.ts:234. The hover projection calls the helper
 * directly at combatProjection.rangeHexState.ts:364.
 *
 * Provisional MekStation rule pending published verification: the combined value for a hull-down Mek WITH
 * partial cover. Pinned MegaMek appends the LOS partial-cover +1
 * (LosEffects.java:1142-1157, appended at ComputeTerrainMods.java:155) and
 * then the hull-down +2 (ComputeTerrainMods.java:290), i.e. +3, whereas the
 * committed spec (openspec/specs/hull-down-position/spec.md) and
 * calculate.ts:188 count +2 "in place of" partial cover.
 */
import type { IAttackerState, ITargetState } from '@/types/gameplay';

import { MovementType, RangeBracket } from '@/types/gameplay';

import { calculateToHit } from '../calculate';
import { calculateHullDownModifier } from '../environmentModifiers';

function attacker(): IAttackerState {
  return {
    gunnery: 4,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
  };
}

function mekTarget(overrides: Partial<ITargetState>): ITargetState {
  return {
    unitType: 'BattleMech',
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    prone: false,
    immobile: false,
    partialCover: false,
    ...overrides,
  };
}

describe('Phase 2.1 hull-down modifier (MegaMek 48fcb2f64 ComputeTerrainMods.java:287-291)', () => {
  describe('helper', () => {
    it('returns no modifier for a target that is not hull-down', () => {
      expect(calculateHullDownModifier(false, true)).toBeNull();
      expect(calculateHullDownModifier(false, false)).toBeNull();
    });

    it('gives +2 to a hull-down BattleMech that has LOS cover', () => {
      expect(calculateHullDownModifier(true, true)).toMatchObject({
        name: 'Hull-Down',
        value: 2,
      });
    });

    it('gives nothing to a hull-down BattleMech without LOS cover', () => {
      expect(calculateHullDownModifier(true, false)).toBeNull();
    });
  });

  describe('shared calculateToHit call site', () => {
    // Gunnery 4, short range, both stationary, no heat: base target 4.
    const range = 3;

    it('a hull-down BattleMech without cover is as easy to hit as an exposed one', () => {
      const exposed = calculateToHit(
        attacker(),
        mekTarget({ hullDown: false, partialCover: false }),
        RangeBracket.Short,
        range,
      );
      const hullDownNoCover = calculateToHit(
        attacker(),
        mekTarget({ hullDown: true, partialCover: false }),
        RangeBracket.Short,
        range,
      );

      expect(exposed.finalToHit).toBe(4);
      expect(hullDownNoCover.finalToHit).toBe(4);
      expect(hullDownNoCover.modifiers.map((m) => m.name)).not.toContain(
        'Hull-Down',
      );
    });

    it('a hull-down BattleMech with LOS cover carries the +2 Hull-Down row', () => {
      const covered = calculateToHit(
        attacker(),
        mekTarget({ hullDown: true, partialCover: true }),
        RangeBracket.Short,
        range,
      );

      expect(covered.finalToHit).toBe(6);
      expect(covered.modifiers.filter((m) => m.name === 'Hull-Down')).toEqual([
        expect.objectContaining({ value: 2 }),
      ]);
    });
  });
});
