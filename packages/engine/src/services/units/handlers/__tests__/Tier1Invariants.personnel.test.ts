import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';

import { createBattleArmorHandler } from '../BattleArmorUnitHandler';
import { createInfantryHandler } from '../InfantryUnitHandler';
import { createProtoMechHandler } from '../ProtoMechUnitHandler';
import { createMockBlkDocument as infantryDocument } from './InfantryUnitHandler.test-helpers';
import { assertPositiveIntegerBV } from './tier1BVInvariants.test-helpers';

describe('BattleArmorUnitHandler Tier 1 Invariants', () => {
  const handler = createBattleArmorHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'BattleArmor',
      mappedUnitType: UnitType.BATTLE_ARMOR,
      name: 'Elemental',
      model: 'Point',
      year: 2868,
      type: 'Clan Level 2',
      tonnage: 4,
      chassis: 'biped',
      trooperCount: 5,
      weightClass: 3,
      cruiseMP: 1,
      jumpingMP: 3,
      armor: [10],
      equipmentByLocation: {},
      rawTags: {},
      ...overrides,
    };
  }

  function defensive(overrides: Partial<IBlkDocument> = {}): number {
    const parsed = handler.parse(makeDoc(overrides));
    if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
    const value = calculateBattleValueForUnit(parsed.data.unit);
    if (value?.kind !== 'battlearmor') throw new Error('Missing BA dispatch');
    return value.breakdown.perTrooper.defensive.total;
  }

  // The fixture is synthetic and unarmed, not an oracle Elemental source.
  // MegaMek 48fcb2f64 BattleArmorBVCalculator.java:84-111,257-274 and
  // BVCalculator.java:650-683: (1 + 10*2.5) * (1 + 2/10 + 0.1) = 33.8.
  it('matches pinned Java defense for the unarmed heavy Elemental fixture', () => {
    expect(defensive()).toBeCloseTo(33.8, 10);
  });

  it('keeps per-trooper defense independent of shooting strength', () => {
    expect(defensive({ trooperCount: 4 })).toBeCloseTo(33.8, 10);
    expect(defensive({ trooperCount: 5 })).toBeCloseTo(33.8, 10);
  });

  // BattleArmorBVCalculator.java:193-204 applies strength factor 7, not 5.
  // Its full unarmed total is round(33.8*7)=237, not the partial port's 169.
  it('matches the unarmed heavy Java total 237 with strength factor 7', () => {
    const parsed = handler.parse(makeDoc());
    expect(handler.calculateBV(parsed.data!.unit)).toBe(237);
  });

  it('applies jump TMM brackets to the Java defensive factor', () => {
    // BVCalculator.java:650-683: jumps 1/2 have TMM 1; jump 3 has TMM 2.
    // The ground run of 1 has TMM 0. This is not a flat jump percentage.
    expect(defensive({ jumpingMP: 0 })).toBeCloseTo(28.6, 10);
    expect(defensive({ jumpingMP: 1 })).toBeCloseTo(31.2, 10);
    expect(defensive({ jumpingMP: 2 })).toBeCloseTo(31.2, 10);
    expect(defensive({ jumpingMP: 3 })).toBeCloseTo(33.8, 10);
  });

  it('BV invariants hold for the synthetic unarmed fixture', () => {
    const result = handler.parse(makeDoc());
    assertPositiveIntegerBV(handler.calculateBV(result.data!.unit));
  });
});

// ============================================================================
// InfantryUnitHandler — invariants (delegates to construction/infantry)
// ============================================================================
//
// Handler delegates BV to calculateInfantryBVFromUnit() which lives in the BV
// pipeline (PR-C1 territory). At the handler level we lock invariants only:
//   - BV is finite, non-negative, integer
//

describe('InfantryUnitHandler Tier 1 Invariants', () => {
  const handler = createInfantryHandler();

  it('BV is finite, non-negative, and integer-valued', () => {
    const result = handler.parse(infantryDocument());
    expect(result.success).toBe(true);
    const bv = handler.calculateBV(result.data!.unit);
    expect(Number.isFinite(bv)).toBe(true);
    expect(Number.isInteger(bv)).toBe(true);
    expect(bv).toBeGreaterThanOrEqual(0);
  });
});

// ============================================================================
// ProtoMechUnitHandler — invariants (delegates to construction/protomech)
// ============================================================================
//
// Handler delegates BV to calculateProtoMechBV() in the BV pipeline. Lock
// invariants only at the handler level.
//

describe('ProtoMechUnitHandler Tier 1 Invariants', () => {
  const handler = createProtoMechHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'ProtoMech',
      mappedUnitType: UnitType.PROTOMECH,
      name: 'Centaur',
      model: 'Standard',
      year: 3060,
      type: 'Clan Level 3',
      tonnage: 5,
      trooperCount: 5,
      cruiseMP: 5,
      jumpingMP: 0,
      armor: [2, 7, 2, 2, 4, 1],
      equipmentByLocation: {},
      rawTags: {},
      ...overrides,
    };
  }

  it('BV is finite, non-negative, and integer-valued', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    const bv = handler.calculateBV(result.data!.unit);
    expect(Number.isFinite(bv)).toBe(true);
    expect(Number.isInteger(bv)).toBe(true);
    expect(bv).toBeGreaterThanOrEqual(0);
  });
});
