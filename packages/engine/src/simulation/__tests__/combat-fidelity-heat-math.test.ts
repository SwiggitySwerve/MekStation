/**
 * Heat helpers from `add-combat-fidelity-suite` (Task 6.5): dissipation
 * without terrain and the water-cooling bonus (depth 1 adds 2; depth 2+ adds
 * working capacity capped at 6, Mek.java:2408-2429, 48fcb2f64).
 */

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
});
