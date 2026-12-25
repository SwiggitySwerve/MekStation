/**
 * Heat helpers from `add-combat-fidelity-suite` (Task 6.5): dissipation
 * without terrain and the water-cooling bonus (depth 1 adds 2; depth 2+ adds
 * working capacity capped at 6, Mek.java:2408-2429, 48fcb2f64).
 */

import {
  AMMO_EXPLOSION_TN_TABLE,
  HEAT_THRESHOLDS,
  HEAT_TO_HIT_TABLE,
  getActiveHeatEffects,
  getAmmoExplosionTN,
  getHeatMovementPenalty,
  getHeatToHitModifier,
  getShutdownTN,
} from '@/constants/heat';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  calculateHeatDissipation,
  getTerrainHeatEffect,
  getWaterCoolingBonus,
} from '@/utils/gameplay/heat';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('combat-fidelity / Heat math (dissipation, water)', () => {
  // -------------------------------------------------------------------------
  // 2. Dissipation: 10 single vs 10 double heat sinks
  // -------------------------------------------------------------------------
  it('Heat dissipation: 10 single HS = 10/turn, 10 double HS = 20/turn', () => {
    // BattleTech double heat sinks dissipate 2 points per turn each;
    // singles dissipate 1. The canonical formula:
    //   dissipation = sum(per-sink-rating) + waterBonus
    // With no water, 10 single = 10, 10 double = 20.
    // Cross-check with `calculateHeatDissipation` (no terrain): the
    // helper returns base + waterBonus and treats baseHeatSinks as
    // already-summed-per-rating, so passing 10 yields 10 and 20 yields
    // 20.
    expect(calculateHeatDissipation(10, [])).toBe(10);
    expect(calculateHeatDissipation(20, [])).toBe(20);
  });

  // -------------------------------------------------------------------------
  // 5. Water-cooling bonus
  // -------------------------------------------------------------------------
  it('Water cooling: depth 0 -> 0, depth 1 -> +2, depth 2+ -> +6 for ten sinks (and dissipation flows through)', () => {
    expect(getWaterCoolingBonus(0, 10)).toBe(0);
    expect(getWaterCoolingBonus(1, 10)).toBe(2);
    expect(getWaterCoolingBonus(2, 10)).toBe(6);
    expect(getWaterCoolingBonus(3, 10)).toBe(6);

    // The helper returns negative-signed totals when fed through the
    // terrain-effect aggregator (cooling is negative heat).
    const shallow = getTerrainHeatEffect(
      [{ type: TerrainType.Water, level: 1 } as never],
      10,
    );
    const deep = getTerrainHeatEffect(
      [{ type: TerrainType.Water, level: 2 } as never],
      10,
    );
    expect(shallow).toBe(-2);
    expect(deep).toBe(-6);

    // Dissipation includes the water bonus. 10 single HS in shallow
    // water -> 12 dissipation; in deep water -> 16 dissipation.
    expect(
      calculateHeatDissipation(10, [
        { type: TerrainType.Water, level: 1 } as never,
      ]),
    ).toBe(12);
    expect(
      calculateHeatDissipation(10, [
        { type: TerrainType.Water, level: 2 } as never,
      ]),
    ).toBe(16);
  });

  it('Threshold effects fire correctly across the canonical TW ladder (5..30)', () => {
    // Movement penalty starts at heat 5: floor(heat/5) MP loss.
    expect(getHeatMovementPenalty(4)).toBe(0);
    expect(getHeatMovementPenalty(5)).toBe(1);
    expect(getHeatMovementPenalty(10)).toBe(2);
    expect(getHeatMovementPenalty(15)).toBe(3);
    expect(getHeatMovementPenalty(20)).toBe(4);
    expect(getHeatMovementPenalty(25)).toBe(5);
    expect(getHeatMovementPenalty(30)).toBe(6);

    // To-hit penalty ladder: 0 below 8, +1 at 8-12, +2 at 13-16, +3 at
    // 17-23, +4 at 24+.
    expect(getHeatToHitModifier(7)).toBe(0);
    expect(getHeatToHitModifier(8)).toBe(1);
    expect(getHeatToHitModifier(13)).toBe(2);
    expect(getHeatToHitModifier(17)).toBe(3);
    expect(getHeatToHitModifier(24)).toBe(4);
    expect(getHeatToHitModifier(30)).toBe(4); // saturates at +4
    expect(HEAT_TO_HIT_TABLE.length).toBe(5); // 5 brackets in the SoT

    // Shutdown TN ladder: <14 = 0 (no check), 14 = TN 4, 18 = TN 6,
    // 22 = TN 8, 26 = TN 10, 30+ = Infinity (auto).
    expect(getShutdownTN(13)).toBe(0);
    expect(getShutdownTN(14)).toBe(4);
    expect(getShutdownTN(18)).toBe(6);
    expect(getShutdownTN(22)).toBe(8);
    expect(getShutdownTN(26)).toBe(10);
    expect(getShutdownTN(30)).toBe(Infinity);

    // Ammo explosion TN ladder: 0 below 19, then TN 4 / 6 / 8 (8 holds at 30+).
    expect(getAmmoExplosionTN(18)).toBe(0);
    expect(getAmmoExplosionTN(19)).toBe(4);
    expect(getAmmoExplosionTN(23)).toBe(6);
    expect(getAmmoExplosionTN(28)).toBe(8);
    // HeatResolver.java:805-806 (48fcb2f64): 30+ still rolls against 8.
    expect(getAmmoExplosionTN(30)).toBe(8);
    expect(AMMO_EXPLOSION_TN_TABLE.length).toBe(3);

    // The effects in force at heat 30, one of each kind.
    expect(getActiveHeatEffects(30)).toEqual([
      'Automatic shutdown',
      'Ammo explosion risk (TN 8)',
      '-6 walking MP',
      '+4 to-hit penalty',
    ]);

    // SoT thresholds are in the expected order — guard against
    // accidental constant reordering.
    expect(HEAT_THRESHOLDS.MOVEMENT_PENALTY).toBe(5);
    expect(HEAT_THRESHOLDS.SHUTDOWN_CHECK).toBe(14);
    expect(HEAT_THRESHOLDS.AUTO_SHUTDOWN).toBe(30);
  });
});
