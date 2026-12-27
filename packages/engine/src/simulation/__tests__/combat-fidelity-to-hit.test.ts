/**
 * To-hit modifier and line-of-sight tests: gunnery, attacker and target
 * movement, immobile and prone targets, range bracket, intervening woods and
 * partial cover.
 */

import { MovementType, RangeBracket } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid, setTerrain } from '@/utils/gameplay/hexGrid';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import {
  calculateAttackerMovementModifier,
  calculateImmobileModifier,
  calculateInterveningTerrainModifier,
  calculatePartialCoverModifier,
  calculateProneModifier,
  calculateTMM,
  createBaseModifier,
  getRangeModifierForBracket,
} from '@/utils/gameplay/toHit';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

// MegaMek 48fcb2f64 LosEffects.java:1104-1123,1686-1730.
function throughWoods(terrain: TerrainType): number {
  const grid = setTerrain(
    createHexGrid({ radius: 1 }),
    { q: 0, r: 0 },
    terrain,
  );
  const los = calculateLOS({ q: -1, r: 0 }, { q: 1, r: 0 }, grid);
  expect(los.hasLOS).toBe(true);
  return (
    calculateInterveningTerrainModifier(los.interveningTerrainEffects)?.value ??
    0
  );
}

describe('combat-fidelity / GATOR matrix (G/A/T/O/R)', () => {
  // -------------------------------------------------------------------------
  // G — Gunnery (base TN)
  // -------------------------------------------------------------------------
  it('Gunnery 0..7 base modifier flows through createBaseModifier as the literal value', () => {
    for (let gunnery = 0; gunnery <= 7; gunnery++) {
      const mod = createBaseModifier(gunnery);
      expect(mod.value).toBe(gunnery);
      expect(mod.source).toBe('base');
      expect(mod.name).toBe('Gunnery Skill');
    }
  });

  // -------------------------------------------------------------------------
  // A — Attacker movement
  // -------------------------------------------------------------------------
  it('Attacker movement: stationary +0 / walk +1 / run +2 / jump +3 (canonical flat table)', () => {
    expect(
      calculateAttackerMovementModifier(MovementType.Stationary).value,
    ).toBe(0);
    expect(calculateAttackerMovementModifier(MovementType.Walk).value).toBe(1);
    expect(calculateAttackerMovementModifier(MovementType.Run).value).toBe(2);
    expect(calculateAttackerMovementModifier(MovementType.Jump).value).toBe(3);
  });

  // -------------------------------------------------------------------------
  // T — Target movement (TMM)
  // -------------------------------------------------------------------------
  it('Target stationary: TMM +0 (no hexes moved)', () => {
    expect(calculateTMM(MovementType.Stationary, 0).value).toBe(0);
  });

  it('Target walk: TMM follows hex bracket (3 hexes -> +1, 5 hexes -> +2)', () => {
    expect(calculateTMM(MovementType.Walk, 3).value).toBe(1);
    expect(calculateTMM(MovementType.Walk, 5).value).toBe(2);
  });

  it('Target run vs jump: jump adds +1 on top of identical hex bracket', () => {
    // 7 hexes -> bracket TMM +3
    const ran = calculateTMM(MovementType.Run, 7);
    const jumped = calculateTMM(MovementType.Jump, 7);
    expect(ran.value).toBe(3);
    expect(jumped.value).toBe(4); // +3 bracket + 1 jump bonus
    expect(jumped.value - ran.value).toBe(1);
  });

  it('Target immobile: -4 (immobilized targets are essentially auto-hits)', () => {
    const mod = calculateImmobileModifier(true);
    expect(mod).not.toBeNull();
    expect(mod!.value).toBe(-4);
    expect(calculateImmobileModifier(false)).toBeNull();
  });

  it('Target prone: close range (<=1 hex) -2, beyond +1', () => {
    const close = calculateProneModifier(true, 1);
    const far = calculateProneModifier(true, 5);
    expect(close).not.toBeNull();
    expect(far).not.toBeNull();
    expect(close!.value).toBe(-2);
    expect(far!.value).toBe(1);
    expect(calculateProneModifier(false, 5)).toBeNull();
  });

  // -------------------------------------------------------------------------
  // O — Other (range bracket)
  // -------------------------------------------------------------------------
  it('Range bracket modifiers: short +0 / medium +2 / long +4 / extreme +6 / out-of-range Infinity', () => {
    expect(getRangeModifierForBracket(RangeBracket.Short).value).toBe(0);
    expect(getRangeModifierForBracket(RangeBracket.Medium).value).toBe(2);
    expect(getRangeModifierForBracket(RangeBracket.Long).value).toBe(4);
    expect(getRangeModifierForBracket(RangeBracket.Extreme).value).toBe(6);
    expect(getRangeModifierForBracket(RangeBracket.OutOfRange).value).toBe(
      Infinity,
    );
  });

  // -------------------------------------------------------------------------
  // R — terRain (cover + woods)
  // -------------------------------------------------------------------------
  it('Light woods adds +1 to-hit when intervening between attacker and target', () => {
    expect(throughWoods(TerrainType.LightWoods)).toBe(1);
  });

  it('Heavy woods adds +2 to-hit when intervening', () => {
    expect(throughWoods(TerrainType.HeavyWoods)).toBe(2);
  });

  it('Partial cover adds +1 to-hit (target-on-hex modifier path)', () => {
    const cover = calculatePartialCoverModifier(true);
    expect(cover).not.toBeNull();
    expect(cover!.value).toBe(1);
    expect(cover!.source).toBe('terrain');
    expect(calculatePartialCoverModifier(false)).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Aggregate cells: cross-axis combinations (not exhaustive — sanity)
  // -------------------------------------------------------------------------
  it('Stacked cell: gunnery 4 + walk +1 + medium range +2 + light woods +1 = TN 8 (sum check)', () => {
    const g = createBaseModifier(4).value;
    const a = calculateAttackerMovementModifier(MovementType.Walk).value;
    const o = getRangeModifierForBracket(RangeBracket.Medium).value;
    const r = throughWoods(TerrainType.LightWoods);
    expect(g + a + o + r).toBe(8);
  });

  it('Edge cell: gunnery 4 + run +2 + extreme +6 + heavy woods +2 = TN 14 (impossible, > 12)', () => {
    // Sanity: a sum > 12 is "impossible" per IToHitCalculation.impossible.
    const g = createBaseModifier(4).value;
    const a = calculateAttackerMovementModifier(MovementType.Run).value;
    const o = getRangeModifierForBracket(RangeBracket.Extreme).value;
    const r = throughWoods(TerrainType.HeavyWoods);
    expect(g + a + o + r).toBe(14);
    expect(g + a + o + r).toBeGreaterThan(12);
  });
});
