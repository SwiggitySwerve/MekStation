/**
 * Tier 1 Handler Invariants — Parity-Style Golden Tests
 *
 * Each block locks down a handler's calculate*() output against a hand-derived
 * exact value computed from the production formula. Tests assert RULE INVARIANTS
 * (BV must be a non-negative integer, BV scales linearly with armor, etc.) plus
 * exact golden values for canonical fixtures, NOT internal call shapes.
 *
 * When a handler's BV/weight/cost formula changes intentionally, update the
 * golden value in the relevant block. When it changes UNINTENTIONALLY, the
 * golden trips and surfaces the regression.
 *
 * Capital ships (JumpShip, SpaceStation, WarShip) get extra coverage because
 * they're BV-load-bearing and were recently refactored (#423).
 *
 * @see src/services/units/handlers/__tests__/PR-C2 plan
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createAerospaceHandler } from '../AerospaceUnitHandler';
import { createBattleArmorHandler } from '../BattleArmorUnitHandler';
import { createConventionalFighterHandler } from '../ConventionalFighterUnitHandler';
import { createDropShipHandler } from '../DropShipUnitHandler';
import { createInfantryHandler } from '../InfantryUnitHandler';
import { createJumpShipHandler } from '../JumpShipUnitHandler';
import { createProtoMechHandler } from '../ProtoMechUnitHandler';
import { createSmallCraftHandler } from '../SmallCraftUnitHandler';
import { createSpaceStationHandler } from '../SpaceStationUnitHandler';
import { createSupportVehicleHandler } from '../SupportVehicleUnitHandler';
import { createVehicleHandler } from '../VehicleUnitHandler';
import { createVTOLHandler } from '../VTOLUnitHandler';
import { createWarShipHandler } from '../WarShipUnitHandler';

// ============================================================================
// Shared invariant assertions
// ============================================================================

/**
 * BV is a non-negative integer (Math.round'd in production).
 * Every Tier 1 handler MUST satisfy this — broken if a handler returns NaN,
 * negative, or non-integer BV.
 */
function assertBVInvariants(bv: number, label: string): void {
  expect(Number.isFinite(bv)).toBe(true);
  expect(Number.isInteger(bv)).toBe(true);
  expect(bv).toBeGreaterThanOrEqual(0);
  // BV should be useful, not microscopic — if a unit returns BV<10 it usually
  // means a missing input was zeroed. Skip this for ProtoMech/Infantry which
  // delegate to external calc and may yield small values for stub fixtures.
  if (label !== 'ProtoMech' && label !== 'Infantry') {
    expect(bv).toBeGreaterThan(0);
  }
}

// ============================================================================
// VehicleUnitHandler — invariants
// ============================================================================
//
// Formula (calculateTypeSpecificBV):
//   bv = round(armorPts * 2.5 * (1 + (cruiseMP - 1) * 0.1))
//

describe('DropShipUnitHandler Tier 1 Invariants', () => {
  const handler = createDropShipHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'DropShip',
      mappedUnitType: UnitType.DROPSHIP,
      name: 'Union',
      model: 'Standard',
      year: 2708,
      type: 'IS Level 2',
      tonnage: 3500,
      motionType: 'Spheroid',
      safeThrust: 3,
      structuralIntegrity: 10,
      fuel: 2500,
      heatsinks: 100,
      sinkType: 0,
      engineType: 0,
      armorType: 0,
      armor: [250, 200, 190, 180], // 820 total (four values, BLKDropshipFile.java:192)
      crew: 21,
      officers: 5,
      gunners: 4,
      passengers: 0,
      marines: 0,
      escapePod: 7,
      lifeBoat: 0,
      equipmentByLocation: {},
      transporters: ['mechbay:12', 'asfbay:2:1', 'cargobay:75.5:1'],
      rawTags: { dockingcollar: 'true' },
      designType: 1, // Military (Aero.java:437-438)
      ...overrides,
    };
  }

  it('BV is finite, integer, > 0 for canonical Union', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    assertBVInvariants(handler.calculateBV(result.data!.unit), 'DropShip');
  });

  it('BV monotonically increases with structural integrity', () => {
    const lo = handler.parse(makeDoc({ structuralIntegrity: 5 }));
    const hi = handler.parse(makeDoc({ structuralIntegrity: 20 }));
    expect(handler.calculateBV(hi.data!.unit)).toBeGreaterThan(
      handler.calculateBV(lo.data!.unit),
    );
  });

  it('safe thrust scales armed offensive BV without changing unarmed defensive BV', () => {
    // AeroBVCalculator.java:137-138: processDefensiveFactor is empty, so thrust scales offensive BV only.
    const unarmedSlow = handler.parse(makeDoc({ safeThrust: 2 }));
    const unarmedFast = handler.parse(makeDoc({ safeThrust: 5 }));
    expect(handler.calculateBV(unarmedFast.data!.unit)).toBe(
      handler.calculateBV(unarmedSlow.data!.unit),
    );

    const armedSlow = handler.parse(
      makeDoc({
        safeThrust: 2,
        equipmentByLocation: { 'Nose Equipment': ['PPC', 'Large Laser'] },
      }),
    );
    const armedFast = handler.parse(
      makeDoc({
        safeThrust: 5,
        equipmentByLocation: { 'Nose Equipment': ['PPC', 'Large Laser'] },
      }),
    );
    expect(handler.calculateBV(armedFast.data!.unit)).toBeGreaterThan(
      handler.calculateBV(armedSlow.data!.unit),
    );
  });
});

// ============================================================================
// JumpShipUnitHandler — capital ship, delegates to calculateLargeAerospaceBV
// ============================================================================
//
// Pinned MegaMek 48fcb2f64 (JumpShipBVCalculator.java:124-139):
//   Defensive: (armor*25 + SI*20 + defEquip) * 0.75
//   Offensive: arc fire pool * speedFactor(MP=1 -> 0.54)
//

describe('JumpShipUnitHandler Tier 1 Invariants', () => {
  const handler = createJumpShipHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'JumpShip',
      mappedUnitType: UnitType.JUMPSHIP,
      name: 'Invader',
      model: 'Standard',
      year: 2631,
      type: 'IS Level 2',
      tonnage: 152000,
      safeThrust: 0,
      structuralIntegrity: 35,
      fuel: 7500,
      heatsinks: 100,
      sinkType: 0,
      engineType: 0,
      armorType: 0,
      armor: [30, 25, 25, 20, 20, 15], // 135 total
      crew: 25,
      officers: 8,
      gunners: 2,
      passengers: 10,
      escapePod: 5,
      lifeBoat: 2,
      equipmentByLocation: {},
      transporters: ['cargobay:100.0:1'],
      rawTags: {
        dockingcollars: '3',
        gravdecks: '2',
        kfrating: '15',
        kfintegrity: '4',
        lithiumfusion: 'false',
      },
      ...overrides,
    };
  }

  it('locks down unarmed defensive BV for canonical Invader-class JumpShip', () => {
    // armor=135, SI=35 -> (135*25 + 35*20) * 0.75 = (3375 + 700) * 0.75 = 3056.25 -> 3056
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    expect(handler.calculateBV(result.data!.unit)).toBe(3056);
  });

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertBVInvariants(handler.calculateBV(result.data!.unit), 'JumpShip');
  });

  it('non-combat K-F drive rating and docking collars do not change BV', () => {
    const base = handler.parse(makeDoc());
    const highKF = handler.parse(
      makeDoc({ rawTags: { ...makeDoc().rawTags, kfrating: '30' } }),
    );
    const moreCollars = handler.parse(
      makeDoc({ rawTags: { ...makeDoc().rawTags, dockingcollars: '6' } }),
    );
    const baseBV = handler.calculateBV(base.data!.unit);
    expect(handler.calculateBV(highKF.data!.unit)).toBe(baseBV);
    expect(handler.calculateBV(moreCollars.data!.unit)).toBe(baseBV);
  });

  it('SI contributes 20 x 0.75 = 15 BV per point and weapons scale by fixed MP=1 speed factor (0.54)', () => {
    const loSI = handler.parse(makeDoc({ structuralIntegrity: 35 }));
    const hiSI = handler.parse(makeDoc({ structuralIntegrity: 45 }));
    expect(
      handler.calculateBV(hiSI.data!.unit) -
        handler.calculateBV(loSI.data!.unit),
    ).toBe((45 - 35) * 20 * 0.75);

    // Adding a single Large Laser (BV 123) in Nose adds 123 * 0.54 = 66.42 -> 3056.25 + 66.42 = 3122.67 -> 3123
    const armed = handler.parse(
      makeDoc({ equipmentByLocation: { 'Nose Equipment': ['Large Laser'] } }),
    );
    expect(handler.calculateBV(armed.data!.unit)).toBe(3123);
  });

  it('weight equals declared tonnage (no internal weight calc for capital ships)', () => {
    const result = handler.parse(makeDoc({ tonnage: 152000 }));
    expect(handler.calculateWeight(result.data!.unit)).toBe(152000);
  });

  it('lithium-fusion does not change BV', () => {
    const docNoLF = makeDoc({
      rawTags: { ...makeDoc().rawTags, lithiumfusion: 'false' },
    });
    const docLF = makeDoc({
      rawTags: { ...makeDoc().rawTags, lithiumfusion: 'true' },
    });
    const noLF = handler.parse(docNoLF);
    const withLF = handler.parse(docLF);

    // BV unchanged
    expect(handler.calculateBV(noLF.data!.unit)).toBe(
      handler.calculateBV(withLF.data!.unit),
    );
  });
});

// ============================================================================
// SpaceStationUnitHandler — capital ship, delegates to calculateLargeAerospaceBV
// ============================================================================
