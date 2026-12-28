import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createDropShipHandler } from '../DropShipUnitHandler';
import { createJumpShipHandler } from '../JumpShipUnitHandler';
import { createMockBlkDocument as dropShipDocument } from './DropShipUnitHandler.test-helpers';
import { assertPositiveIntegerBV } from './tier1BVInvariants.test-helpers';

describe('DropShipUnitHandler Tier 1 Invariants', () => {
  const handler = createDropShipHandler();

  const makeDoc = (overrides: Partial<IBlkDocument> = {}) =>
    dropShipDocument({ equipmentByLocation: {}, ...overrides });

  it('BV is finite, integer, > 0 for canonical Union', () => {
    const result = handler.parse(makeDoc());
    expect(result.success).toBe(true);
    assertPositiveIntegerBV(handler.calculateBV(result.data!.unit));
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
      transporters: [
        'cargobay:100.0:1',
        ...Array<string>(3).fill('dockingcollar'),
      ],
      rawTags: {
        grav_deck: '2',
        kfrating: '15',
        kfintegrity: '4',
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
    assertPositiveIntegerBV(handler.calculateBV(result.data!.unit));
  });

  it('non-combat K-F drive rating and docking collars do not change BV', () => {
    const base = handler.parse(makeDoc());
    const highKF = handler.parse(
      makeDoc({ rawTags: { ...makeDoc().rawTags, kfrating: '30' } }),
    );
    const moreCollars = handler.parse(
      makeDoc({ transporters: [...Array<string>(6).fill('dockingcollar')] }),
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
    const docNoLF = makeDoc();
    const docLF = makeDoc({
      rawTags: { ...makeDoc().rawTags, 'lithium-fusion': '1' },
    });
    const noLF = handler.parse(docNoLF);
    const withLF = handler.parse(docLF);

    // BV unchanged
    expect(handler.calculateBV(noLF.data!.unit)).toBe(
      handler.calculateBV(withLF.data!.unit),
    );
  });
});
