/**
 * Focused tests for live uniform Fighter & Small Craft paid armor mass
 * (distinct from independent allocated armor mass), patchwork & Fixed-Wing
 * Support preservation, absent-budget installed-source preservation, and
 * uniform Fighter point over-allocation validation. The store-edit cases are in
 * `useAerospaceStore.editorMass.paidArmor.test.ts`, the status bar and structure
 * tab case in `AerospaceStatusBar.editorMass.paidArmor.test.tsx`.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestEntity.java:584-616` (`getWeightArmor` = `getLabArmorTonnage()`, `getWeightAllocatedArmor`)
 *   - `TestEntity.java:1106-1115,1148-1154` (`correctArmorOverAllocation`, `getArmorPoints`)
 *   - `TestAero.java:604-627,1105-1109` (`correctArmor`, `calculateWeightExact`)
 *   - `TestSmallCraft.java:514-529,844` (`correctArmor`, `calculateWeightExact`)
 *   - `TestSupportVehicle.java:773-774,1563-1565` (`getWeightArmor` = `supportVee.getArmorWeight()`)
 *   - `BLKFile.java:1371-1373`, `BLKSmallCraftFile.java:200-204`,
 *     `BLKAeroSpaceFighterFile.java:212`, `BLKConvFighterFile.java:174`
 * - `megameklab`: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 *   - `ASStructureTab.java:474-485,748-754`, `DSStructureTab.java:536-543`, `SVArmorTab.java:239-244`
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  AerospaceArc,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { loadCatalogAerospaceState } from '@/utils/construction/aerospace/__tests__/editorMass.paidArmor.test-helpers';

import { computeAerospaceEditorMass } from '../editorMass';
import { projectAerospaceEditorMassDocument } from '../editorMassDocument';
import {
  resolveAerospaceSourceArmor,
  type AerospaceArmorSource,
} from '../sourceArmor';
import { validateAerospaceUnit } from '../validationRules';

function makeArmorSource(
  overrides: Partial<AerospaceArmorSource> = {},
): AerospaceArmorSource {
  return {
    unitType: 'AeroSpaceFighter',
    tonnage: 90,
    type: 'IS Level 2',
    armorType: 0,
    armor: [84, 60, 60, 44],
    rawTags: {},
    ...overrides,
  };
}

describe('resolveAerospaceSourceArmor — paid armor weight vs independent allocatedWeight', () => {
  it('honors explicit armorWeight on uniform TestAero while retaining independent allocatedWeight', () => {
    // Paid 15.5 t with 0 allocated points (e.g., after clearAllArmor)
    const cleared = resolveAerospaceSourceArmor(
      makeArmorSource({
        armor: [0, 0, 0, 0],
        rawTags: { armorWeight: '15.5' },
      }),
    );
    expect(cleared).toMatchObject({
      supported: true,
      verifier: 'TestAero',
      termKey: 'getWeightArmor',
      weight: 15.5,
      allocatedWeight: 0,
      allocatedPoints: 0,
      limits: {
        maximumTonnage: null,
        maximumPoints: 720,
        availablePoints: 248,
      },
    });

    // Over-allocated: 264 pts (16.5 t allocated) on 15.5 t paid budget (248 available)
    const overAllocated = resolveAerospaceSourceArmor(
      makeArmorSource({
        armor: [100, 60, 60, 44],
        rawTags: { armorWeight: '15.5' },
      }),
    );
    expect(overAllocated).toMatchObject({
      supported: true,
      verifier: 'TestAero',
      termKey: 'getWeightArmor',
      weight: 15.5,
      allocatedWeight: 16.5,
      allocatedPoints: 264,
      limits: {
        maximumTonnage: null,
        maximumPoints: 720,
        availablePoints: 248,
      },
    });

    // Absent armorWeight (imported stock BLK): weight equals installed allocatedWeight
    const stock = resolveAerospaceSourceArmor(makeArmorSource());
    expect(stock).toMatchObject({
      supported: true,
      weight: 15.5,
      allocatedWeight: 15.5,
      allocatedPoints: 248,
      limits: { availablePoints: 248 },
    });
  });

  it('rejects invalid, negative, or empty armorWeight tags fail-closed on uniform TestAero and TestSmallCraft', () => {
    for (const bad of ['NaN', '-0.5', 'Infinity', 'abc', '']) {
      const fighterRes = resolveAerospaceSourceArmor(
        makeArmorSource({ rawTags: { armorWeight: bad } }),
      );
      expect(fighterRes.supported).toBe(false);
      if (!fighterRes.supported) {
        expect(fighterRes.reason).toMatch(/armorWeight/i);
      }

      const scRes = resolveAerospaceSourceArmor(
        makeArmorSource({
          unitType: 'SmallCraft',
          tonnage: 150,
          structuralIntegrity: 6,
          motionType: 'Aerodyne',
          armorType: 41,
          rawTags: { armorWeight: bad },
        }),
      );
      expect(scRes.supported).toBe(false);
      if (!scRes.supported) {
        expect(scRes.reason).toMatch(/armorWeight/i);
      }
    }
  });

  it('keeps patchwork ASF on getWeightAllocatedArmor and ignores any armorWeight tag', () => {
    const res = resolveAerospaceSourceArmor(
      makeArmorSource({
        tonnage: 50,
        type: 'Mixed (IS Chassis) Experimental',
        armorType: 7,
        armor: [0, 32, 0, 0],
        rawTags: {
          armorWeight: '99',
          Nose_armor_type: '0',
          'Right Wing_armor_type': '4', // Hardened: 32 / 8 = 4.0 t
          'Left Wing_armor_type': '0',
          Aft_armor_type: '0',
        },
      }),
    );
    expect(res).toMatchObject({
      supported: true,
      verifier: 'TestAero',
      termKey: 'getWeightAllocatedArmor',
      weight: 4,
      allocatedWeight: 4,
      allocatedPoints: 32,
      isPatchwork: true,
    });
  });

  it('retains independent allocatedWeight on SmallCraft when armorWeight diverges from SI-bonus points', () => {
    // Dragonstar at SI 8 (bonus 32 pts): 272 pts -> (272 - 32)/16 = 15.0 t allocated, while paid = 15.5 t
    const res = resolveAerospaceSourceArmor(
      makeArmorSource({
        unitType: 'SmallCraft',
        tonnage: 150,
        structuralIntegrity: 8,
        motionType: 'Aerodyne',
        armorType: 41,
        armor: [86, 62, 62, 62],
        rawTags: { armorWeight: '15.5' },
      }),
    );
    expect(res).toMatchObject({
      supported: true,
      verifier: 'TestSmallCraft',
      termKey: 'getWeightArmor',
      weight: 15.5,
      allocatedWeight: 15,
      allocatedPoints: 272,
      limits: {
        maximumTonnage: 36,
        maximumPoints: 608,
        availablePoints: 280,
      },
    });
  });
});

describe('computeAerospaceEditorMass — live paid armor vs installed-source, patchwork, and FWS', () => {
  it('preserves installed-source calculation when editor armorTonnage budget is absent (undefined) and fails closed on invalid armorTonnage', () => {
    const ahabState = loadCatalogAerospaceState('Ahab AHB-443.json');
    const { armorTonnage: _omitted, ...withoutBudget } = ahabState;

    const projected = projectAerospaceEditorMassDocument({
      ...withoutBudget,
      armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
    });
    expect(projected.document?.rawTags.armorWeight).toBeUndefined();

    const mass = computeAerospaceEditorMass({
      ...withoutBudget,
      armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
    });
    expect(mass.available).toBe(true);
    if (!mass.available) return;
    // 248 pts / 17.92 (IS Ferro-Aluminum) -> 14.0 t installed-source fallback when budget omitted
    expect(mass.terms.getWeightArmor).toBe(14);
    expect(mass.used).toBe(88.5);

    const astrolux = loadCatalogAerospaceState(
      "'Astrolux' Staryacht LC-100.json",
    );
    const { armorTonnage: _scOmitted, ...scWithoutBudget } = astrolux;
    const scProjected = projectAerospaceEditorMassDocument(scWithoutBudget);
    expect(scProjected.document?.rawTags.armorWeight).toBeUndefined();
    const scMass = computeAerospaceEditorMass(scWithoutBudget);
    expect(scMass.available).toBe(true);
    if (scMass.available) {
      expect(scMass.terms.getWeightArmor).toBe(5);
      expect(scMass.used).toBe(200);
    }

    // Invalid non-finite or negative armorTonnage must fail closed
    for (const badTonnage of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const badResult = computeAerospaceEditorMass({
        ...ahabState,
        armorTonnage: badTonnage,
      });
      expect(badResult.available).toBe(false);
      if (!badResult.available) {
        expect(badResult.status).toBe('incomplete');
        expect(badResult.terms?.getWeightArmor).toBeUndefined();
      }
    }
  });
});

describe('validateAerospaceUnit — Fighter point over-allocation (TestAero.java:624, TestEntity.java:1106-1115)', () => {
  const baseAsfInput = {
    tonnage: 50,
    subType: AerospaceSubType.AEROSPACE_FIGHTER,
    engineType: AerospaceEngineType.FUSION,
    safeThrust: 6,
    structuralIntegrity: 5,
    fuelTons: 5,
    quartersTons: 0,
    crewCount: 0,
  };

  it('enforces exact availablePoints boundary on uniform ASF and CF without rejecting unallocated paid armor', () => {
    // 50 t Standard ASF: 10.0 t paid = 160 available pts
    expect(
      validateAerospaceUnit({
        ...baseAsfInput,
        arcArmor: {
          [AerospaceArc.NOSE]: 60,
          [AerospaceArc.LEFT_WING]: 40,
          [AerospaceArc.RIGHT_WING]: 40,
          [AerospaceArc.AFT]: 20,
        },
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 10,
        },
      }),
    ).toEqual([]);

    // Unallocated paid armor (0 pts on 10.0 t paid) is legal
    expect(
      validateAerospaceUnit({
        ...baseAsfInput,
        arcArmor: {},
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 10,
        },
      }),
    ).toEqual([]);

    // 161 pts > 160 available -> VAL-AERO-ARMOR-TOTAL
    expect(
      validateAerospaceUnit({
        ...baseAsfInput,
        arcArmor: {
          [AerospaceArc.NOSE]: 61,
          [AerospaceArc.LEFT_WING]: 40,
          [AerospaceArc.RIGHT_WING]: 40,
          [AerospaceArc.AFT]: 20,
        },
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 10,
        },
      }),
    ).toEqual([
      {
        ruleId: 'VAL-AERO-ARMOR-TOTAL',
        message: 'Total armor 161 exceeds available armor 160',
      },
    ]);

    // Conventional Fighter: 50 t Standard CF, 2.0 t paid = 32 available pts
    const cfBase = {
      ...baseAsfInput,
      subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
      engineType: AerospaceEngineType.ICE,
    };
    expect(
      validateAerospaceUnit({
        ...cfBase,
        arcArmor: { [AerospaceArc.NOSE]: 32 },
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 2,
        },
      }),
    ).toEqual([]);
    expect(
      validateAerospaceUnit({
        ...cfBase,
        arcArmor: { [AerospaceArc.NOSE]: 33 },
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 2,
        },
      }),
    ).toEqual([
      {
        ruleId: 'VAL-AERO-ARMOR-TOTAL',
        message: 'Total armor 33 exceeds available armor 32',
      },
    ]);

    // Armor-type density downgrade: 12.0 t IS Ferro-Aluminum = floor(12 * 17.92) = 215 pts; 230 pts fails
    expect(
      validateAerospaceUnit({
        ...baseAsfInput,
        tonnage: 60,
        arcArmor: {
          [AerospaceArc.NOSE]: 80,
          [AerospaceArc.LEFT_WING]: 55,
          [AerospaceArc.RIGHT_WING]: 55,
          [AerospaceArc.AFT]: 40,
        },
        fighterArmor: {
          armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
          armorTonnage: 12,
        },
      }),
    ).toEqual([
      {
        ruleId: 'VAL-AERO-ARMOR-TOTAL',
        message: 'Total armor 230 exceeds available armor 215',
      },
    ]);
  });

  it('skips patchwork fighters, ignores inapplicable arcs, and fails closed on non-finite/negative fighter armorTonnage', () => {
    // Patchwork fighter (TestEntity.java:1107) skips uniform point over-allocation
    expect(
      validateAerospaceUnit({
        ...baseAsfInput,
        arcArmor: { [AerospaceArc.NOSE]: 86 },
        fighterArmor: {
          armorType: ArmorTypeEnum.PATCHWORK,
          armorTonnage: 0,
          isPatchwork: true,
        },
      }),
    ).toEqual([]);

    // Inapplicable LEFT_SIDE arc on ASF is ignored when summing fighter armor
    expect(
      validateAerospaceUnit({
        ...baseAsfInput,
        arcArmor: {
          [AerospaceArc.NOSE]: 160,
          [AerospaceArc.LEFT_SIDE]: 50,
        },
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: 10,
        },
      }),
    ).toEqual([]);

    // Non-finite / negative paid armorTonnage fails closed
    for (const badTonnage of [Number.NaN, -0.5, Number.POSITIVE_INFINITY]) {
      const errs = validateAerospaceUnit({
        ...baseAsfInput,
        arcArmor: { [AerospaceArc.NOSE]: 10 },
        fighterArmor: {
          armorType: ArmorTypeEnum.STANDARD,
          armorTonnage: badTonnage,
        },
      });
      expect(errs).toHaveLength(1);
      expect(errs[0].ruleId).toBe('VAL-AERO-ARMOR-TOTAL');
      expect(errs[0].message).toMatch(/unavailable/i);
    }
  });
});
