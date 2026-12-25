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
// SpaceStationUnitHandler — capital ship, MegaMek JumpShipBVCalculator (0.7)
// ============================================================================
//
// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
//   JumpShipBVCalculator.java:94-139
//   defensiveBV = (armorPts * 25 + SI * 20) * 0.7
//   offensiveSpeedFactorMP = 0 (speedFactor = 0.44)
//

describe('SpaceStationUnitHandler Tier 1 Invariants', () => {
  const handler = createSpaceStationHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'Space Station',
      mappedUnitType: UnitType.SPACE_STATION,
      name: 'Olympus',
      model: 'Recharge Station',
      year: 2785,
      type: 'IS Level 2',
      tonnage: 50000,
      safeThrust: 0,
      structuralIntegrity: 50,
      fuel: 1000,
      heatsinks: 200,
      sinkType: 0,
      armorType: 0,
      armor: [100, 80, 80, 60, 60, 40], // 420 total
      crew: 150,
      officers: 20,
      gunners: 10,
      passengers: 500,
      escapePod: 100,
      lifeBoat: 20,
      equipmentByLocation: {},
      // 'cargobay:10000.0:4' is parsed as cap=10000
      // 'mechbay:12' is parsed as cap=12
      // 'asfbay:6:1' is parsed as cap=6
      transporters: [
        'cargobay:10000.0:4',
        'mechbay:12',
        'asfbay:6:1',
        ...Array<string>(6).fill('dockingcollar'),
      ],
      rawTags: {
        stationtype: 'recharge',
        grav_deck: '3',
        hpg: 'true',
        pressurizedmodules: '10',
      },
      ...overrides,
    };
  }

  it('BV is finite, integer, > 0 for canonical Olympus station', () => {
    // We DON'T lock an exact golden here because bay capacity sum depends on
    // transporter parser internals. Instead we lock the dependency-free
    // invariants and rely on the dedicated bay test below for exactness.
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    assertBVInvariants(handler.calculateBV(result.data!.unit), 'SpaceStation');
  });

  it('unarmed station BV matches MegaMek defensive formula ((armor*25 + SI*20) * 0.7)', () => {
    // defensive = (420*25 + 50*20) * 0.7 = (10500 + 1000) * 0.7 = 8050
    const docNoBays: IBlkDocument = { ...makeDoc(), transporters: [] };
    const result = handler.parse(docNoBays);
    expect(result.success).toBe(true);
    expect(handler.calculateBV(result.data!.unit)).toBe(8050);
  });

  it('SI contributes 20 * 0.7 (14) defensive BV per point', () => {
    const docNoBays: IBlkDocument = { ...makeDoc(), transporters: [] };
    const lowSI = handler.parse({ ...docNoBays, structuralIntegrity: 50 });
    const hiSI = handler.parse({ ...docNoBays, structuralIntegrity: 75 });
    const diff =
      handler.calculateBV(hiSI.data!.unit) -
      handler.calculateBV(lowSI.data!.unit);
    expect(diff).toBe((75 - 50) * 20 * 0.7);
  });

  it('non-combat bays and docking collars do not change BV, while mounted weapons scale by MP=0 speed factor (0.44)', () => {
    const docNoBays: IBlkDocument = { ...makeDoc(), transporters: [] };
    const withBays = handler.parse(makeDoc());
    const c3 = handler.parse({
      ...docNoBays,
      transporters: [...Array<string>(3).fill('dockingcollar')],
    });
    const c6 = handler.parse({
      ...docNoBays,
      transporters: [...Array<string>(6).fill('dockingcollar')],
    });
    expect(handler.calculateBV(withBays.data!.unit)).toBe(8050);
    expect(handler.calculateBV(c6.data!.unit)).toBe(
      handler.calculateBV(c3.data!.unit),
    );

    // ISLargeLaser BV = 123; SpaceStation offensive speed factor for MP=0 is 0.44
    // total = round(8050 + 123 * 0.44) = round(8104.12) = 8104
    const armed = handler.parse({
      ...docNoBays,
      equipmentByLocation: {
        'Nose Equipment': ['ISLargeLaser'],
      },
    });
    expect(armed.success).toBe(true);
    expect(handler.calculateBV(armed.data!.unit)).toBe(8104);
  });

  it('weight equals declared tonnage (no internal weight calc)', () => {
    const result = handler.parse(makeDoc());
    expect(handler.calculateWeight(result.data!.unit)).toBe(50000);
  });

  it('HPG capability does not change BV', () => {
    const docHPG = makeDoc({
      rawTags: { ...makeDoc().rawTags, hpg: 'true' },
    });
    const docNoHPG = makeDoc({
      rawTags: { ...makeDoc().rawTags, hpg: 'false' },
    });
    const withHPG = handler.parse(docHPG);
    const noHPG = handler.parse(docNoHPG);
    expect(handler.calculateBV(withHPG.data!.unit)).toBe(
      handler.calculateBV(noHPG.data!.unit),
    );
  });
});

// ============================================================================
// WarShipUnitHandler — capital ship, MegaMek WarShipBVCalculator (0.8)
// ============================================================================
//
// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
//   WarShipBVCalculator.java:80-160
//   defensiveBV = (armorPts * 25 + SI * 20) * 0.8
//   offensiveBV = arc-weighted weapon BV * speedFactor(safeThrust)
//

describe('WarShipUnitHandler Tier 1 Invariants', () => {
  const handler = createWarShipHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'WarShip',
      mappedUnitType: UnitType.WARSHIP,
      name: 'McKenna',
      model: 'Battleship',
      year: 2652,
      type: 'IS Level 3',
      tonnage: 1400000,
      safeThrust: 2,
      structuralIntegrity: 75,
      fuel: 10000,
      heatsinks: 5000,
      sinkType: 1,
      engineType: 0,
      armorType: 0,
      armor: [800, 500, 500, 450, 475, 475], // 3200 total (six values, BLKWarshipFile.java:258)
      crew: 2200,
      officers: 150,
      gunners: 400,
      marines: 60,
      passengers: 20,
      escapePod: 50,
      lifeBoat: 20,
      equipmentByLocation: {},
      transporters: ['mechbay:24', 'asfbay:12:2', 'cargobay:5000.0:1'],
      rawTags: {
        kfdrivetype: 'standard',
        lfbattery: 'true',
        sailarea: '1000',
        hardpoints: '6',
        grav_deck: '3',
        grav_deck_large: '1',
      },
      ...overrides,
    };
  }

  it('BV is finite, integer, > 0 for canonical McKenna', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    assertBVInvariants(handler.calculateBV(result.data!.unit), 'WarShip');
  });

  it('unarmed WarShip BV matches MegaMek defensive formula ((armor*25 + SI*20) * 0.8)', () => {
    // defensive = (3200*25 + 75*20) * 0.8 = (80000 + 1500) * 0.8 = 65200
    const result = handler.parse({ ...makeDoc(), transporters: [] });
    expect(result.success).toBe(true);
    expect(handler.calculateBV(result.data!.unit)).toBe(65200);
  });

  it('LF battery and transport bays do not add combat BV on an unarmed hull', () => {
    const docNoBays: IBlkDocument = { ...makeDoc(), transporters: [] };
    const withBays = handler.parse(makeDoc());
    const noLF = handler.parse({
      ...docNoBays,
      rawTags: { ...docNoBays.rawTags, lfbattery: 'false' },
    });
    const withLF = handler.parse({
      ...docNoBays,
      rawTags: { ...docNoBays.rawTags, lfbattery: 'true' },
    });
    expect(handler.calculateBV(withBays.data!.unit)).toBe(65200);
    expect(handler.calculateBV(withLF.data!.unit)).toBe(
      handler.calculateBV(noLF.data!.unit),
    );
  });

  it('safeThrust scales offensive BV on armed WarShips and leaves unarmed defensive BV unchanged', () => {
    const docNoBays: IBlkDocument = { ...makeDoc(), transporters: [] };
    const unarmed2 = handler.parse({ ...docNoBays, safeThrust: 2 });
    const unarmed4 = handler.parse({ ...docNoBays, safeThrust: 4 });
    expect(handler.calculateBV(unarmed2.data!.unit)).toBe(65200);
    expect(handler.calculateBV(unarmed4.data!.unit)).toBe(65200);

    const armedBase: IBlkDocument = {
      ...docNoBays,
      equipmentByLocation: {
        'Nose Equipment': ['Naval Laser 55'],
      },
    };
    const armed2 = handler.parse({ ...armedBase, safeThrust: 2 });
    const armed4 = handler.parse({ ...armedBase, safeThrust: 4 });
    const bv2 = handler.calculateBV(armed2.data!.unit);
    const bv4 = handler.calculateBV(armed4.data!.unit);
    expect(bv2).toBeGreaterThan(65200);
    expect(bv4).toBeGreaterThan(bv2);
  });

  it('weight equals declared tonnage', () => {
    const result = handler.parse(makeDoc());
    expect(handler.calculateWeight(result.data!.unit)).toBe(1400000);
  });
});

// ============================================================================
// Cross-handler invariant: MegaMek capital type modifiers
// ============================================================================
//
// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
//   WarShip (0.80) > JumpShip (0.75) > SpaceStation (0.70)
//

describe('Capital ship BV class hierarchy', () => {
  function makeWarShip(): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'WarShip',
      mappedUnitType: UnitType.WARSHIP,
      name: 'Test WarShip',
      model: '',
      year: 2700,
      type: 'IS Level 2',
      tonnage: 100000,
      safeThrust: 2,
      structuralIntegrity: 30,
      fuel: 5000,
      heatsinks: 50,
      sinkType: 0,
      engineType: 0,
      armorType: 0,
      armor: [20, 20, 20, 20, 20, 20], // 120 total
      crew: 20,
      equipmentByLocation: {},
      rawTags: {
        kfdrivetype: 'standard',
      },
    };
  }

  function makeJumpShip(): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'JumpShip',
      mappedUnitType: UnitType.JUMPSHIP,
      name: 'Test JumpShip',
      model: '',
      year: 2700,
      type: 'IS Level 2',
      tonnage: 100000,
      safeThrust: 0,
      structuralIntegrity: 30,
      fuel: 5000,
      heatsinks: 50,
      sinkType: 0,
      engineType: 0,
      armorType: 0,
      armor: [20, 20, 20, 20, 20, 20], // 120 total
      crew: 20,
      equipmentByLocation: {},
      transporters: [...Array<string>(2).fill('dockingcollar')],
      rawTags: {
        kfrating: '10',
        kfintegrity: '3',
      },
    };
  }

  function makeStation(): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'Space Station',
      mappedUnitType: UnitType.SPACE_STATION,
      name: 'Test Station',
      model: '',
      year: 2700,
      type: 'IS Level 2',
      tonnage: 100000,
      safeThrust: 0,
      structuralIntegrity: 30,
      fuel: 0,
      heatsinks: 50,
      sinkType: 0,
      armorType: 0,
      armor: [20, 20, 20, 20, 20, 20], // 120 total
      crew: 20,
      equipmentByLocation: {},
      transporters: [...Array<string>(2).fill('dockingcollar')],
      rawTags: {
        stationtype: 'orbital',
      },
    };
  }

  it('orders WarShip (0.80) > JumpShip (0.75) > SpaceStation (0.70) on identical armor and SI', () => {
    // Base defensive = 120*25 + 30*20 = 3600
    // WarShip:      3600 * 0.80 = 2880
    // JumpShip:     3600 * 0.75 = 2700
    // SpaceStation: 3600 * 0.70 = 2520
    const ws = createWarShipHandler().parse(makeWarShip());
    const js = createJumpShipHandler().parse(makeJumpShip());
    const ss = createSpaceStationHandler().parse(makeStation());
    expect(ws.success).toBe(true);
    expect(js.success).toBe(true);
    expect(ss.success).toBe(true);

    const wsBV = createWarShipHandler().calculateBV(ws.data!.unit);
    const jsBV = createJumpShipHandler().calculateBV(js.data!.unit);
    const ssBV = createSpaceStationHandler().calculateBV(ss.data!.unit);
    expect(wsBV).toBe(2880);
    expect(jsBV).toBe(2700);
    expect(ssBV).toBe(2520);
    expect(wsBV).toBeGreaterThan(jsBV);
    expect(jsBV).toBeGreaterThan(ssBV);
  });
});
