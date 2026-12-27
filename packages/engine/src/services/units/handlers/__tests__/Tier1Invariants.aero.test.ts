import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { createAerospaceHandler } from '../AerospaceUnitHandler';
import { ConventionalFighterUnitHandler } from '../ConventionalFighterUnitHandler';
import { createSmallCraftHandler } from '../SmallCraftUnitHandler';
import { createMockBlkDocument as conventionalFighterDocument } from './ConventionalFighterUnitHandler.test-helpers';
import { createMockBlkDocument as smallCraftDocument } from './SmallCraftUnitHandler.test-helpers';
import { assertPositiveIntegerBV } from './tier1BVInvariants.test-helpers';

describe('AerospaceUnitHandler Tier 1 Invariants', () => {
  const handler = createAerospaceHandler();

  function makeDoc(overrides: Partial<IBlkDocument> = {}): IBlkDocument {
    return {
      blockVersion: 1,
      version: 'MAM0',
      unitType: 'Aero',
      mappedUnitType: UnitType.AEROSPACE,
      name: 'Stuka',
      model: 'STU-K5',
      year: 2571,
      type: 'IS Level 2',
      tonnage: 100,
      safeThrust: 5,
      fuel: 400,
      structuralIntegrity: 8,
      heatsinks: 20,
      sinkType: 0,
      armor: [30, 24, 24, 18], // 96 total
      equipmentByLocation: {},
      rawTags: {},
      ...overrides,
    };
  }

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertPositiveIntegerBV(handler.calculateBV(result.data!.unit));
  });
});

// ============================================================================
// ConventionalFighterUnitHandler — invariants
// ============================================================================
//
// BV delegates to the aerospace BV calculator (see
// AerospaceHandlerBV.singleOwner.test.ts); the rules are not restated here.
//

describe('ConventionalFighterUnitHandler Tier 1 Invariants', () => {
  const handler = new ConventionalFighterUnitHandler();

  // Unarmed, with 48 armor points.
  const makeDoc = (overrides: Partial<IBlkDocument> = {}) =>
    conventionalFighterDocument({ equipmentByLocation: {}, ...overrides });

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertPositiveIntegerBV(handler.calculateBV(result.data!.unit));
  });

  it('BV is lower than equivalent ASF (1.5x vs 2x armor multiplier)', () => {
    // Equal armor/SI/thrust between conv vs ASF — conv must always be lower BV.
    const convDoc = makeDoc({ safeThrust: 5, structuralIntegrity: 6 });
    const conv = handler.parse(convDoc);
    const convBV = handler.calculateBV(conv.data!.unit);

    const asf = createAerospaceHandler();
    const asfDoc: IBlkDocument = {
      ...convDoc,
      unitType: 'Aero',
      mappedUnitType: UnitType.AEROSPACE,
    };
    const asfRes = asf.parse(asfDoc);
    expect(asfRes.success).toBe(true);
    const asfBV = asf.calculateBV(asfRes.data!.unit);

    expect(asfBV).toBeGreaterThan(convBV);
  });
});

//
// BV delegates to the aerospace BV calculator (see
// AerospaceHandlerBV.singleOwner.test.ts); the rules are not restated here.
//

describe('SmallCraftUnitHandler Tier 1 Invariants', () => {
  const handler = createSmallCraftHandler();

  // Unarmed, with 120 armor points.
  const makeDoc = (overrides: Partial<IBlkDocument> = {}) =>
    smallCraftDocument({ equipmentByLocation: {}, ...overrides });

  it('BV invariants hold for canonical fixture', () => {
    const result = handler.parse(makeDoc());
    assertPositiveIntegerBV(handler.calculateBV(result.data!.unit));
  });
});
