/**
 * Heat sink calculation invariants.
 *
 * Per BattleTech rules:
 *  - Single HS: 1 dissipation/ton; Double HS: 2 dissipation/ton, same weight.
 *  - The engine carries some sinks weight-free: fusion 10, fission 5,
 *    fuel cell 1, every other engine 0. That count is also the minimum.
 *  - "External" = above engine-integral; consumes critical slots.
 *  - Engine-integral count = floor(rating/25) for fusion engines, 0 otherwise.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 *  [HS-FREE] equipment/Engine.java:480-494 getWeightFreeEngineHeatSinks
 *  [FUSION]  equipment/Engine.java:352-365 isFusion
 *  [HS-WT]   verifier/TestMek.java:276-291 heatSinks - weightFree; compact
 *            sinks weigh their tonnage less weightFree x 1.5
 *  [HS-MIN]  verifier/TestMek.java:749-755 invalid when count < weightFree
 *  [CHS]     equipment/MiscType.java:6959-6962 1 Compact Heat Sink = 1.5 t
 */

import {
  EngineType,
  VehicleOnlyEngineType,
} from '@/types/construction/EngineType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';

import { getWeightFreeEngineHeatSinks } from '../engineCalculations';
import {
  calculateExternalHeatSinks,
  calculateExternalHeatSinkSlots,
  calculateHeatDissipation,
  calculateHeatSinkWeight,
  getHeatSinkSummary,
  heatSinkMinimumError,
  validateHeatSinks,
} from '../heatSinkCalculations';

describe('getWeightFreeEngineHeatSinks [HS-FREE][FUSION]', () => {
  it.each([
    EngineType.STANDARD,
    EngineType.XL_IS,
    EngineType.XL_CLAN,
    EngineType.LIGHT,
    EngineType.XXL,
    EngineType.COMPACT,
  ])('fusion-class %s carries 10', (engineType) => {
    expect(getWeightFreeEngineHeatSinks(engineType)).toBe(10);
  });

  it.each([
    [EngineType.FISSION, 5],
    [EngineType.FUEL_CELL, 1],
    [EngineType.ICE, 0],
    [VehicleOnlyEngineType.NONE, 0],
    [VehicleOnlyEngineType.STEAM, 0],
    [VehicleOnlyEngineType.BATTERY, 0],
  ])('non-fusion %s carries %i', (engineType, expected) => {
    expect(getWeightFreeEngineHeatSinks(engineType)).toBe(expected);
  });
});

describe('calculateHeatDissipation', () => {
  it('Single HS: 1 dissipation per sink', () => {
    expect(calculateHeatDissipation(HeatSinkType.SINGLE, 10)).toBe(10);
    expect(calculateHeatDissipation(HeatSinkType.SINGLE, 18)).toBe(18);
  });

  it('Double HS: 2 dissipation per sink', () => {
    expect(calculateHeatDissipation(HeatSinkType.DOUBLE_IS, 10)).toBe(20);
    expect(calculateHeatDissipation(HeatSinkType.DOUBLE_CLAN, 12)).toBe(24);
  });
});

describe('calculateExternalHeatSinks', () => {
  it('subtracts engine-integral count from total', () => {
    // 250 fusion → 10 integral; 12 total → 2 external
    expect(calculateExternalHeatSinks(12, 250, EngineType.STANDARD)).toBe(2);
  });

  it('clamps to 0 when integral exceeds total', () => {
    // 400 fusion → 16 integral; 10 total → 0 external (clamped)
    expect(calculateExternalHeatSinks(10, 400, EngineType.STANDARD)).toBe(0);
  });

  it('returns total for non-fusion engines (no integral capacity)', () => {
    expect(calculateExternalHeatSinks(15, 250, EngineType.ICE)).toBe(15);
  });
});

describe('calculateHeatSinkWeight [HS-WT]', () => {
  const FUSION = EngineType.STANDARD;

  it('returns 0 t for a fusion engine with 10 or fewer heat sinks', () => {
    expect(calculateHeatSinkWeight(10, HeatSinkType.SINGLE, FUSION)).toBe(0);
    expect(calculateHeatSinkWeight(5, HeatSinkType.SINGLE, FUSION)).toBe(0);
  });

  it('charges 1 t per sink above 10 for Single HS on fusion', () => {
    expect(calculateHeatSinkWeight(15, HeatSinkType.SINGLE, FUSION)).toBe(5);
    expect(calculateHeatSinkWeight(20, HeatSinkType.SINGLE, FUSION)).toBe(10);
  });

  it('charges 1 t per sink above 10 for Double HS (same weight as singles)', () => {
    expect(calculateHeatSinkWeight(15, HeatSinkType.DOUBLE_IS, FUSION)).toBe(5);
    expect(calculateHeatSinkWeight(15, HeatSinkType.DOUBLE_CLAN, FUSION)).toBe(
      5,
    );
  });

  it.each([
    // 10 single sinks less the engine's weight-free count.
    ['XL fusion: 10 - 10 = 0', EngineType.XL_IS, 0],
    ['fission: 10 - 5 = 5', EngineType.FISSION, 5],
    ['fuel cell: 10 - 1 = 9', EngineType.FUEL_CELL, 9],
    ['ICE: 10 - 0 = 10', EngineType.ICE, 10],
  ])('10 single sinks, %s t', (_label, engineType, expected) => {
    expect(calculateHeatSinkWeight(10, HeatSinkType.SINGLE, engineType)).toBe(
      expected,
    );
  });

  it('keeps the compact per-sink weight against the engine allowance [CHS]', () => {
    // 12 x 1.5 = 18 t less 10 x 1.5 = 15 t free (fusion) -> 3 t.
    expect(calculateHeatSinkWeight(12, HeatSinkType.COMPACT, FUSION)).toBe(3);
    // Fission frees 5 x 1.5 = 7.5 t of 18 t -> 10.5 t.
    expect(
      calculateHeatSinkWeight(12, HeatSinkType.COMPACT, EngineType.FISSION),
    ).toBe(10.5);
  });
});

describe('heatSinkMinimumError [HS-MIN]', () => {
  it.each([
    [EngineType.STANDARD, 9, 10],
    [EngineType.FISSION, 4, 5],
    [EngineType.FUEL_CELL, 0, 1],
  ])('%s rejects %i (minimum %i)', (engineType, count, minimum) => {
    expect(heatSinkMinimumError(count, engineType)).toBe(
      `Minimum ${minimum} heat sinks required (have ${count})`,
    );
    expect(heatSinkMinimumError(minimum, engineType)).toBeNull();
  });

  it('places no minimum on an ICE engine', () => {
    expect(heatSinkMinimumError(0, EngineType.ICE)).toBeNull();
  });
});

describe('calculateExternalHeatSinkSlots (slot count for external sinks)', () => {
  it('Single HS: 1 slot each', () => {
    expect(calculateExternalHeatSinkSlots(5, HeatSinkType.SINGLE)).toBe(5);
  });

  it('Double IS HS: 3 slots each', () => {
    expect(calculateExternalHeatSinkSlots(2, HeatSinkType.DOUBLE_IS)).toBe(6);
  });

  it('Double Clan HS: 2 slots each', () => {
    expect(calculateExternalHeatSinkSlots(3, HeatSinkType.DOUBLE_CLAN)).toBe(6);
  });
});

describe('validateHeatSinks', () => {
  it('flags fewer than 10 heat sinks', () => {
    const r = validateHeatSinks(
      5,
      HeatSinkType.SINGLE,
      200,
      EngineType.STANDARD,
    );
    expect(r.isValid).toBe(false);
    expect(r.errors.some((e) => /Minimum 10/.test(e))).toBe(true);
  });

  it('passes for 10+ heat sinks', () => {
    const r = validateHeatSinks(
      10,
      HeatSinkType.SINGLE,
      250,
      EngineType.STANDARD,
    );
    expect(r.isValid).toBe(true);
  });

  it('warns about excessive externals (>20)', () => {
    // 250 fusion = 10 integral; 35 total = 25 external → warning
    const r = validateHeatSinks(
      35,
      HeatSinkType.SINGLE,
      250,
      EngineType.STANDARD,
    );
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});

describe('getHeatSinkSummary', () => {
  it('returns the full configuration breakdown', () => {
    // 250 fusion → 10 integral; 14 total → 4 external; first-10 free → 4 t weight
    const s = getHeatSinkSummary(
      14,
      HeatSinkType.SINGLE,
      250,
      EngineType.STANDARD,
    );
    expect(s.integrated).toBe(10);
    expect(s.external).toBe(4);
    expect(s.weight).toBe(4); // 14 - 10 = 4 paid sinks × 1 t
    expect(s.dissipation).toBe(14); // single, total 14
    expect(s.weightFree).toBe(10);
  });

  it('reports the fission allowance as weight-free [HS-FREE]', () => {
    const s = getHeatSinkSummary(
      12,
      HeatSinkType.SINGLE,
      250,
      EngineType.FISSION,
    );
    expect(s.weightFree).toBe(5);
    expect(s.weight).toBe(7);
  });

  it('handles double heat sinks with proper dissipation', () => {
    const s = getHeatSinkSummary(
      12,
      HeatSinkType.DOUBLE_IS,
      250,
      EngineType.STANDARD,
    );
    expect(s.dissipation).toBe(24); // 12 × 2
  });
});

describe('unknown heat sink type', () => {
  it('counts one point and one slot per sink, and is refused', () => {
    const unknown = 'INVALID' as unknown as HeatSinkType;
    expect(calculateHeatDissipation(unknown, 10)).toBe(10);
    expect(calculateExternalHeatSinkSlots(5, unknown)).toBe(5);
    const result = validateHeatSinks(15, unknown, 250, EngineType.STANDARD);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]).toContain('Unknown heat sink type');
  });
});
