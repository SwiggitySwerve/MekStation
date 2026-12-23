/**
 * Focused vehicle-year validation tests for `validateVehicleSourceRules(unit, validationYear?)`
 * and `vehicleIntroYearErrors` across combat vehicles, VTOLs, and ground support vehicles.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `TestTank.java:426-428` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestSupportVehicle.java:1221-1223` (`showIncorrectIntroYear() && hasIncorrectIntroYear(buff)`)
 *   - `TestEntity.java:90,286-293,301-314,1471-1622`
 *   - `TestXMLOption.java:82-86,198-205`
 *   - `Entity.java:351,1774-1829,1876-1886,17365-17370,17917-17926`
 *   - `Engine.java:245-259,518-528,808-1101`
 *   - `BLKTankFile.java:143-166,240-242`, `BLKVTOLFile.java:94-114,174-176`,
 *     `BLKSupportTankFile.java:99-107,169-171`, `BLKSupportVTOLFile.java:99-107,165-167`,
 *     `BLKLargeSupportTankFile.java:99-110,171-173`
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { VTOLUnitHandler } from '@/services/units/handlers/VTOLUnitHandler';
import vehicleSources from '@/services/units/unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { projectEditorVehicleSourceRuleInput } from '../editorSourceRules';
import {
  resolveVehicleTechSide,
  vehicleArmorIntroYearErrors,
  vehicleEngineIntroYearErrors,
  vehicleEquipmentIntroYearErrors,
  vehicleIntroYearErrors,
  vehicleOmniIntroYearErrors,
} from '../introYear';
import {
  validateVehicleSourceRules,
  type VehicleSourceRuleInput,
} from '../sourceRules';

const blkParser = new BlkParserService();
const tankHandler = new VehicleUnitHandler();
const vtolHandler = new VTOLUnitHandler();
const supportHandler = new SupportVehicleUnitHandler();

function getFixtureContent(fragment: string): string {
  const row = vehicleSources.rows.find((entry) =>
    entry.path.includes(fragment),
  );
  if (!row) throw new Error(`Missing pinned vehicle fixture: ${fragment}`);
  return row.content;
}

function replaceTag(content: string, tag: string, value: string): string {
  const pattern = new RegExp(`<${tag}>\\r?\\n[^\\r\\n]*\\r?\\n</${tag}>`);
  if (!pattern.test(content)) {
    throw new Error(`Tag <${tag}> not found in BLK content`);
  }
  return content.replace(pattern, `<${tag}>\n${value}\n</${tag}>`);
}

function parseTank(content: string) {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const res = tankHandler.parse(parsed.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

function parseVTOL(content: string) {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const res = vtolHandler.parse(parsed.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

function parseSupport(content: string) {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const res = supportHandler.parse(parsed.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

function sparseCombatUnit(
  overrides: Partial<
    Extract<VehicleSourceRuleInput, { readonly unitType: UnitType.VEHICLE }>
  > = {},
): Extract<VehicleSourceRuleInput, { readonly unitType: UnitType.VEHICLE }> {
  return {
    unitType: UnitType.VEHICLE,
    isSuperheavy: false,
    tonnage: 50,
    motionType: GroundMotionType.TRACKED,
    movement: { cruiseMP: 4, jumpMP: 0 },
    engineType: 0,
    engineRating: 200,
    armorType: 0,
    equipment: [],
    techBase: TechBase.INNER_SPHERE,
    metadata: { year: 3050 },
    totalArmorPoints: 100,
    maxArmorPoints: 215,
    armorByLocation: { Front: 40, Left: 20, Right: 20, Rear: 20 },
    ...overrides,
  };
}

function sparseSupportUnit(
  overrides: Partial<
    Extract<
      VehicleSourceRuleInput,
      { readonly unitType: UnitType.SUPPORT_VEHICLE }
    >
  > = {},
): Extract<
  VehicleSourceRuleInput,
  { readonly unitType: UnitType.SUPPORT_VEHICLE }
> {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    sizeClass: SupportVehicleSizeClass.MEDIUM,
    barRating: 7,
    armorTechRating: 3,
    tonnage: 40,
    motionType: GroundMotionType.WHEELED,
    movement: { cruiseMP: 4, jumpMP: 0 },
    engineType: 1,
    engineRating: 160,
    armorType: 48,
    equipment: [],
    techBase: TechBase.INNER_SPHERE,
    metadata: { year: 2500 },
    totalArmorPoints: 20,
    maxArmorPoints: 88,
    armorByLocation: { Front: 8, Left: 4, Right: 4, Rear: 4 },
    ...overrides,
  };
}

// TestEntity.java:301-314,1471-1622. The public handler must use the
// supplied construction year independently of the source's design year.
describe('BLK handler year and weight handoffs', () => {
  const ranger = 'Ranger Armored Fighting Vehicle';
  const skadi = 'Skadi Swift Attack VTOL';
  const boreas = 'Boreas Cavalry Hovercraft';
  const cases = [
    {
      name: ranger,
      accepted: 3049,
      violation: 'Magshot has intro date of 3054',
      validate: (source: string, validationYear?: number) =>
        tankHandler.validate(parseTank(source), { validationYear }),
    },
    {
      name: skadi,
      accepted: 3049,
      violation: 'ER Micro Laser (Clan) has intro date of 3054',
      validate: (source: string, validationYear?: number) =>
        vtolHandler.validate(parseVTOL(source), { validationYear }),
    },
    {
      name: boreas,
      accepted: 3003,
      violation: 'Laser Rifle (Mauser IIC IAS) has intro date of 3008',
      validate: (source: string, validationYear?: number) =>
        supportHandler.validate(parseSupport(source), { validationYear }),
    },
  ];
  it.each(cases)(
    '$name honors the override in both directions and falls back for zero and minus one',
    ({ name, accepted, violation, validate }) => {
      const original = getFixtureContent(name);
      const early = replaceTag(original, 'year', String(accepted - 1));
      const edge = replaceTag(original, 'year', String(accepted));
      expect(validate(edge).errors).toEqual([]);
      expect(validate(early).errors).toEqual([violation]);
      expect(validate(early, accepted).errors).toEqual([]);
      expect(validate(edge, accepted - 1).errors).toEqual([violation]);
      for (const year of [0, -1])
        expect(validate(early, year).errors).toEqual([violation]);
      const rebuilt =
        early +
        '\n<originalBuildYear>\n' +
        accepted +
        '\n</originalBuildYear>\n';
      expect(validate(rebuilt).errors).toEqual([]);
    },
  );

  it('retains independent engine, armor and chassis sources for VTOL and support', () => {
    expect(parseVTOL(getFixtureContent(skadi))).toMatchObject({
      clanEngine: true,
      armorTechLevel: 8,
    });
    expect(parseSupport(getFixtureContent(boreas))).toMatchObject({
      clanEngine: false,
      armorTechLevel: 2,
      isOmni: true,
    });
  });

  it('identifies the missing mount when capacity cannot be established', () => {
    const original = parseSupport(getFixtureContent(boreas));
    const name = 'UnidentifiedSupportEquipment';
    const edited = {
      ...original,
      equipment: [
        ...original.equipment,
        { ...original.equipment[0], equipmentId: name, name },
      ],
    };
    expect(() => supportHandler.calculateWeight(edited)).toThrow(
      /Construction weight unavailable:.*UnidentifiedSupportEquipment/,
    );
    const issues = supportHandler.validate({
      ...edited,
      totalWeight: Number.NaN,
      remainingTonnage: Number.NaN,
    }).errors;
    expect(issues).toEqual([
      expect.stringMatching(
        /Construction weight unavailable:.*UnidentifiedSupportEquipment/,
      ),
    ]);
    expect(supportHandler.validate(edited).isValid).toBe(false);
    expect(
      supportHandler.validate({ ...original, totalWeight: Number.NaN }).errors,
    ).toEqual([expect.stringContaining('Invalid weight comparison')]);
  });

  it('checks changes to the loaded fuel even with a stale reported total', () => {
    const unit = parseSupport(getFixtureContent(boreas));
    const over = { ...unit, fuelTonnage: 0.146 };
    expect(supportHandler.calculateWeight(over)).toBe(0.76);
    const expected = ['Total weight (760 kg) exceeds tonnage (750 kg)'];
    expect(supportHandler.validate(over).errors).toEqual(expected);
    expect(
      supportHandler.validate({ ...over, totalWeight: 0.76 }).errors,
    ).toEqual(expected);
    expect(
      supportHandler.validate({ ...unit, totalWeight: 0.76 }).errors,
    ).toEqual(expected);
  });

  it.each([-0.001, NaN, Infinity])(
    'rejects invalid fuel %s before it changes the sum',
    (fuelTonnage) => {
      const unit = { ...parseSupport(getFixtureContent(boreas)), fuelTonnage };
      expect(() => supportHandler.calculateWeight(unit)).toThrow(
        /Construction weight unavailable:.*fuel/i,
      );
      expect(supportHandler.validate(unit).errors).toEqual([
        expect.stringMatching(/Construction weight unavailable:.*fuel/i),
      ]);
    },
  );

  it('keeps the installed and remaining weights at the native kilogram precision', () => {
    // mm-data 50f7efef0 AToW Companion/Hover/Boreas Cavalry Hovercraft Prime.blk.
    // TestSupportVehicle.java:756-775, 643 kg installed on a 750 kg chassis.
    const basis = getFixtureContent(boreas);
    const original = parseSupport(basis);
    expect(supportHandler.calculateWeight(original)).toBe(0.643);
    expect(original).toMatchObject({
      totalWeight: 0.643,
      remainingTonnage: 0.107,
    });
    const heavier = parseSupport(replaceTag(basis, 'fuel', '0.031'));
    expect(supportHandler.calculateWeight(heavier)).toBe(0.645);
    expect(heavier).toMatchObject({
      totalWeight: 0.645,
      remainingTonnage: 0.105,
    });
  });
});

describe('resolveVehicleTechSide', () => {
  it('prefers lossless sourceTechnology over binary techBase on mixed units', () => {
    expect(
      resolveVehicleTechSide({
        techBase: TechBase.INNER_SPHERE,
        sourceTechnology: {
          chassisTechBase: TechBase.INNER_SPHERE,
          isMixedTech: true,
        },
      }),
    ).toEqual({ clan: false, mixed: true });

    expect(
      resolveVehicleTechSide({
        techBase: TechBase.CLAN,
        sourceTechnology: {
          chassisTechBase: TechBase.CLAN,
          isMixedTech: true,
        },
      }),
    ).toEqual({ clan: true, mixed: true });
  });

  it('falls back to techBase text for editor and sparse projections', () => {
    expect(resolveVehicleTechSide({ techBase: 'Mixed (IS Chassis)' })).toEqual({
      clan: false,
      mixed: true,
    });
    expect(
      resolveVehicleTechSide({ techBase: 'Mixed (Clan Chassis)' }),
    ).toEqual({
      clan: true,
      mixed: true,
    });
    expect(resolveVehicleTechSide({ techBase: 'Clan Level 4' })).toEqual({
      clan: true,
      mixed: false,
    });
    expect(resolveVehicleTechSide({ techBase: 'IS Level 2' })).toEqual({
      clan: false,
      mixed: false,
    });
  });
});

describe('pinned combat vehicle (TestTank) year boundary, override, sentinel, and originalBuildYear', () => {
  // Real pinned IS combat vehicle: Ranger Armored Fighting Vehicle VV22
  // (ISMagshotGR intro 3054, ISERSmallLaser intro 3052, IS FF 2557, Fusion 2100).
  const rangerBaseline = getFixtureContent('Ranger Armored Fighting Vehicle');

  it('passes at margin (3049) and fails just-earlier (3048) on an otherwise legal edited combat vehicle', () => {
    const atMargin = parseTank(replaceTag(rangerBaseline, 'year', '3049'));
    const justEarlier = parseTank(replaceTag(rangerBaseline, 'year', '3048'));

    expect(validateVehicleSourceRules(atMargin).errors).toEqual([]);
    expect(validateVehicleSourceRules(justEarlier).errors).toEqual([
      'Magshot has intro date of 3054',
    ]);
  });

  it('honors positive validationYear override and non-positive sentinel fallback on combat vehicles', () => {
    const atMargin = parseTank(replaceTag(rangerBaseline, 'year', '3049'));
    const justEarlier = parseTank(replaceTag(rangerBaseline, 'year', '3048'));

    // Positive override rescues earlier unit without altering its metadata.year
    expect(validateVehicleSourceRules(justEarlier, 3049).errors).toEqual([]);
    // Positive override tightens legal unit below its metadata.year
    expect(validateVehicleSourceRules(atMargin, 3048).errors).toEqual([
      'Magshot has intro date of 3054',
    ]);
    // Sentinels (undefined, -1, 0, -100, NaN) fall back to unit.metadata.year
    for (const sentinel of [undefined, -1, 0, -100, Number.NaN]) {
      expect(validateVehicleSourceRules(atMargin, sentinel).errors).toEqual([]);
      expect(validateVehicleSourceRules(justEarlier, sentinel).errors).toEqual([
        'Magshot has intro date of 3054',
      ]);
    }
  });

  it('applies originalBuildYear across equipment, armor, engine, and Omni checks', () => {
    // Fury CX-17 armor facts (IS Reactive 3063) on otherwise legal Tamerlane chassis
    const furyArmorUnit = sparseCombatUnit({
      metadata: { year: 3052 },
      armorType: 2,
      armorTechLevel: 7,
    });
    expect(validateVehicleSourceRules(furyArmorUnit).errors).toEqual([
      'Reactive armor has intro date of 3063',
    ]);
    expect(
      validateVehicleSourceRules({ ...furyArmorUnit, originalBuildYear: 3058 })
        .errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules({ ...furyArmorUnit, originalBuildYear: 3057 })
        .errors,
    ).toEqual(['Reactive armor has intro date of 3063']);
    // Non-positive originalBuildYear is ignored (Entity.java:17924-17926)
    expect(
      validateVehicleSourceRules({ ...furyArmorUnit, originalBuildYear: 0 })
        .errors,
    ).toEqual(['Reactive armor has intro date of 3063']);
    expect(
      validateVehicleSourceRules({ ...furyArmorUnit, originalBuildYear: -1 })
        .errors,
    ).toEqual(['Reactive armor has intro date of 3063']);

    // Engine with originalBuildYear (IS Light Fusion = 3050)
    const lightEngineUnit = sparseCombatUnit({
      metadata: { year: 3040 },
      engineType: 4, // BLK LIGHT
      engineRating: 200,
      clanEngine: false,
    });
    expect(validateVehicleSourceRules(lightEngineUnit).errors).toEqual([
      '200 Light has intro date of 3050',
    ]);
    expect(
      validateVehicleSourceRules({
        ...lightEngineUnit,
        originalBuildYear: 3045,
      }).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules({
        ...lightEngineUnit,
        originalBuildYear: 3044,
      }).errors,
    ).toEqual(['200 Light has intro date of 3050']);
    // Positive validationYear combines with distinct positive originalBuildYear (TestEntity.java:1613-1616)
    expect(
      validateVehicleSourceRules(
        { ...lightEngineUnit, originalBuildYear: 3045 },
        3040,
      ).errors,
    ).toEqual([]);
  });

  it('checks IS (3003) and Clan/Mixed (2849) Omni vehicle intro dates with margin 5', () => {
    const isOmni = sparseCombatUnit({
      isOmni: true,
      metadata: { year: 2998 },
    });
    expect(validateVehicleSourceRules(isOmni).errors).toEqual([]);
    expect(
      validateVehicleSourceRules({ ...isOmni, metadata: { year: 2997 } })
        .errors,
    ).toEqual(['Omni technology has intro date of 3003']);
    expect(
      validateVehicleSourceRules(
        { ...isOmni, metadata: { year: 2997 }, originalBuildYear: 2998 },
        -1,
      ).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules({ ...isOmni, metadata: { year: 2997 } }, 2998)
        .errors,
    ).toEqual([]);

    // Mixed (IS Chassis) Omni uses Clan/Mixed OmniVehicle date 2849 (TestEntity.java:1478-1479)
    const mixedIsOmni = sparseCombatUnit({
      isOmni: true,
      techBase: TechBase.INNER_SPHERE,
      sourceTechnology: {
        chassisTechBase: TechBase.INNER_SPHERE,
        isMixedTech: true,
      },
      metadata: { year: 2844 },
    });
    expect(validateVehicleSourceRules(mixedIsOmni).errors).toEqual([]);
    expect(
      validateVehicleSourceRules({ ...mixedIsOmni, metadata: { year: 2843 } })
        .errors,
    ).toEqual(['Omni technology has intro date of 2849']);

    // Clan Omni vehicle also uses 2849
    expect(
      vehicleOmniIntroYearErrors({
        year: 2843,
        isOmni: true,
        clan: true,
        mixed: false,
      }),
    ).toEqual(['Omni technology has intro date of 2849']);
    expect(
      vehicleOmniIntroYearErrors({
        year: 2844,
        isOmni: true,
        clan: true,
        mixed: false,
      }),
    ).toEqual([]);
  });
});

describe('pinned VTOL (TestTank) intro-year checks across equipment, armor, engine, and Omni', () => {
  // Real pinned Clan VTOL: Skadi Swift Attack VTOL (year 3099, Clan Level 4,
  // engine_type 2 Clan XL 2819, armor_type 1 Clan FF 2815,
  // CLERMicroLaser 3054, CLUltraAC10 2820).
  const skadiBaseline = getFixtureContent('Skadi Swift Attack VTOL');

  it('passes baseline and proves at-margin (3049) vs just-earlier (3048) equipment on real VTOL', () => {
    const baseline = parseVTOL(skadiBaseline);
    expect(validateVehicleSourceRules(baseline).errors).toEqual([]);

    const atMargin = parseVTOL(replaceTag(skadiBaseline, 'year', '3049'));
    const justEarlier = parseVTOL(replaceTag(skadiBaseline, 'year', '3048'));

    expect(validateVehicleSourceRules(atMargin).errors).toEqual([]);
    expect(validateVehicleSourceRules(justEarlier).errors).toEqual([
      'ER Micro Laser (Clan) has intro date of 3054',
    ]);

    // Positive validationYear rescues and tightens; sentinel falls back to unit year
    expect(validateVehicleSourceRules(justEarlier, 3049).errors).toEqual([]);
    expect(validateVehicleSourceRules(baseline, 3048).errors).toEqual([
      'ER Micro Laser (Clan) has intro date of 3054',
    ]);
    expect(validateVehicleSourceRules(justEarlier, -1).errors).toEqual([
      'ER Micro Laser (Clan) has intro date of 3054',
    ]);
    expect(validateVehicleSourceRules(justEarlier, 0).errors).toEqual([
      'ER Micro Laser (Clan) has intro date of 3054',
    ]);
    expect(
      validateVehicleSourceRules({ ...justEarlier, originalBuildYear: 3049 })
        .errors,
    ).toEqual([]);
  });

  it('checks Clan XL engine (2819) and Clan FF armor (2815) on VTOL even when clanEngine/armorTechLevel are omitted', () => {
    // Strip weapons from parsed Skadi so only Clan XL engine (2819) and Clan FF armor (2815) bound the year.
    // A sparse editor projection inherits its chassis side (BLKVTOLFile.java:96-102,152).
    const {
      clanEngine: _engine,
      armorTechLevel: _armor,
      ...sparse
    } = parseVTOL(skadiBaseline);
    const bareSkadi = { ...sparse, equipment: [] };
    expect(bareSkadi).not.toHaveProperty('clanEngine');
    expect(bareSkadi).not.toHaveProperty('armorTechLevel');

    // At 2814: Clan XL 2819 <= 2819 and Clan FF 2815 <= 2819 -> valid
    expect(validateVehicleSourceRules(bareSkadi, 2814).errors).toEqual([]);
    // At 2813: Clan XL 2819 > 2818 fails (Skadi is 30 t, 10 MP, VTOL factor 140 -> 160 XL)
    expect(validateVehicleSourceRules(bareSkadi, 2813).errors).toEqual([
      '160 XL has intro date of 2819',
    ]);
    // At 2809: both Clan FF 2815 and Clan XL 2819 fail in Java order (armor before engine)
    expect(validateVehicleSourceRules(bareSkadi, 2809).errors).toEqual([
      'Ferro-Fibrous armor has intro date of 2815',
      '160 XL has intro date of 2819',
    ]);
  });

  it('checks Omni intro year on VTOLs', () => {
    const omniVtol = {
      ...parseVTOL(skadiBaseline),
      equipment: [],
      isOmni: true,
      metadata: { year: 2843 },
    };
    expect(validateVehicleSourceRules(omniVtol).errors).toEqual([
      'Omni technology has intro date of 2849',
    ]);
    expect(validateVehicleSourceRules(omniVtol, 2844).errors).toEqual([]);
  });
});

describe('pinned ground support vehicle (TestSupportVehicle) distinct engine/armor/equipment/Omni policies', () => {
  // Real pinned support vehicles from vehicles.pinned.json:
  // - Boreas Cavalry Hovercraft Prime (SupportTank, Clan Level 5, year 3015, Fuel Cell 1950, BAR 8, Mauser IIC IAS 3008)
  // - Small Steamer (SupportTank, IS Level 2, year 2100, Steam 1950, BAR 2, unarmed)
  // - HMRV 'Oppie' O-65 (LargeSupportTank, IS Level 3, year 2822, Fusion 2100, BAR 8)
  const boreasBaseline = getFixtureContent('Boreas Cavalry Hovercraft');
  const steamerBaseline = getFixtureContent('Small Steamer');
  const oppieBaseline = getFixtureContent('Oppie O-65');

  it('passes all pinned support vehicle baselines without false positives', () => {
    expect(
      validateVehicleSourceRules(parseSupport(boreasBaseline)).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules(parseSupport(steamerBaseline)).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules(parseSupport(oppieBaseline)).errors,
    ).toEqual([]);
  });

  it('proves at-margin (3003) vs just-earlier (3002) equipment and override/sentinel on real support vehicle', () => {
    const atMargin = parseSupport(replaceTag(boreasBaseline, 'year', '3003'));
    const justEarlier = parseSupport(
      replaceTag(boreasBaseline, 'year', '3002'),
    );

    expect(validateVehicleSourceRules(atMargin).errors).toEqual([]);
    expect(validateVehicleSourceRules(justEarlier).errors).toEqual([
      'Laser Rifle (Mauser IIC IAS) has intro date of 3008',
    ]);
    expect(validateVehicleSourceRules(justEarlier, 3003).errors).toEqual([]);
    expect(validateVehicleSourceRules(atMargin, 3002).errors).toEqual([
      'Laser Rifle (Mauser IIC IAS) has intro date of 3008',
    ]);
    expect(validateVehicleSourceRules(justEarlier, -1).errors).toEqual([
      'Laser Rifle (Mauser IIC IAS) has intro date of 3008',
    ]);
    expect(
      validateVehicleSourceRules({ ...justEarlier, originalBuildYear: 3003 })
        .errors,
    ).toEqual([]);
  });

  it('enforces pinned SUPPORT_VEE_ENGINE intro dates and short names without combat-engine false positives', () => {
    // Small Steamer (Steam 1950): 1945 valid, 1944 invalid ("Steam has intro date of 1950")
    const steamer = parseSupport(steamerBaseline);
    expect(validateVehicleSourceRules(steamer, 1945).errors).toEqual([]);
    expect(validateVehicleSourceRules(steamer, 1944).errors).toEqual([
      'Steam has intro date of 1950',
    ]);

    // Support Fusion (2100) omits rating prefix and NEVER promotes to Large Fusion (2630)
    // even when derived rating > 400 (Engine.java:259,520-521,993,1029).
    const largeSupportFusion = sparseSupportUnit({
      engineType: 0, // FUSION
      engineRating: 450,
      metadata: { year: 2500 },
    });
    expect(validateVehicleSourceRules(largeSupportFusion).errors).toEqual([]);
    expect(validateVehicleSourceRules(largeSupportFusion, 2095).errors).toEqual(
      [],
    );
    expect(validateVehicleSourceRules(largeSupportFusion, 2094).errors).toEqual(
      ['Fusion has intro date of 2100'],
    );

    // Support ICE (1950), Fuel Cell (1950), and Fission (2100) preserve distinct SUPPORT_*_TA
    // dates (not combat 2100 / 2295 / 2470), preventing false positives on early support vehicles.
    expect(
      validateVehicleSourceRules(
        sparseSupportUnit({ engineType: 1, metadata: { year: 1960 } }), // ICE
      ).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules(
        sparseSupportUnit({ engineType: 6, metadata: { year: 2200 } }), // FUEL_CELL
      ).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules(
        sparseSupportUnit({ engineType: 7, metadata: { year: 2300 } }), // FISSION
      ).errors,
    ).toEqual([]);
    expect(
      validateVehicleSourceRules(
        sparseSupportUnit({ engineType: 7, metadata: { year: 2094 } }), // FISSION
      ).errors,
    ).toEqual(['Fission has intro date of 2100']);
    expect(
      validateVehicleSourceRules(
        sparseSupportUnit({ engineType: 9, metadata: { year: 2094 } }), // MAGLEV
      ).errors,
    ).toEqual(['MagLev has intro date of 2100']);

    // Invalid support-vehicle engine codes (XL/XXL/Light/Compact) set engineType=-1 in Java
    // (Engine.java:245-253) and therefore do not emit intro-year errors.
    for (const invalidSvEngineCode of [2, 3, 4, 5]) {
      expect(
        vehicleEngineIntroYearErrors({
          year: 2000,
          engineCode: invalidSvEngineCode,
          engineRating: 200,
          clanEngine: false,
          clan: false,
          mixed: false,
          isSupportVehicle: true,
        }),
      ).toEqual([]);
    }
  });

  it('checks combat armor on support vehicles while keeping BAR 2..10 unflagged and supporting Omni', () => {
    // BAR 2..10 (codes 43..51) are skipped in hasIncorrectIntroYear (ArmorIntroduction.ts)
    const barUnit = sparseSupportUnit({
      armorType: 49,
      barRating: 8,
      // Isolate introduction year from the heavy armor chassis requirement
      // (MegaMek 48fcb2f64 TestSupportVehicle.java:1299-1302).
      equipment: [{ equipmentId: 'Armored Chassis', location: 'Body' }],
      metadata: { year: 2000 },
    });
    expect(validateVehicleSourceRules(barUnit).errors).toEqual([]);

    // Combat armor (Reactive, code 2 -> 3063) on a support vehicle IS flagged;
    // mount Armored Chassis to isolate the intro-year check from TestSupportVehicle.java:1291-1297.
    const reactiveSv = sparseSupportUnit({
      armorType: 2,
      armorTechLevel: 7,
      metadata: { year: 3057 },
      equipment: [{ equipmentId: 'Armored Chassis', location: 'Body' }],
    });
    expect(validateVehicleSourceRules(reactiveSv).errors).toEqual([
      'Reactive armor has intro date of 3063',
    ]);
    expect(validateVehicleSourceRules(reactiveSv, 3058).errors).toEqual([]);
    expect(
      validateVehicleSourceRules({ ...reactiveSv, originalBuildYear: 3058 })
        .errors,
    ).toEqual([]);

    // Omni support vehicle (when isOmni is supplied) uses TA_OMNI_VEHICLE (IS 3003, Clan 2849)
    const omniSv = sparseSupportUnit({
      isOmni: true,
      metadata: { year: 2997 },
    });
    expect(validateVehicleSourceRules(omniSv).errors).toEqual([
      'Omni technology has intro date of 3003',
    ]);
    expect(validateVehicleSourceRules(omniSv, 2998).errors).toEqual([]);
  });
});

describe('mixed-tech, BOTH equipment, EI/DNI exemption, patchwork armor, and sparse projection safety', () => {
  it('checks opposite-side equipment on lossless sourceTechnology mixed vehicles and BOTH items on Clan vehicles', () => {
    // Native parsed Mixed (IS Chassis) carries binary techBase='Inner Sphere' plus sourceTechnology.isMixedTech=true
    const mixedIsWithClanLaser = sparseCombatUnit({
      techBase: TechBase.INNER_SPHERE,
      sourceTechnology: {
        chassisTechBase: TechBase.INNER_SPHERE,
        isMixedTech: true,
      },
      metadata: { year: 2811 },
      equipment: [{ equipmentId: 'CLERMediumLaser', location: 'Turret' }], // intro 2817
    });
    expect(validateVehicleSourceRules(mixedIsWithClanLaser).errors).toEqual([
      'ER Medium Laser (Clan) has intro date of 2817',
    ]);
    expect(
      validateVehicleSourceRules(mixedIsWithClanLaser, 2812).errors,
    ).toEqual([]);

    // Single-tech IS unit skips Clan-only equipment (DATE_NONE on IS side)
    const pureIsWithClanLaser = sparseCombatUnit({
      techBase: TechBase.INNER_SPHERE,
      metadata: { year: 2811 },
      equipment: [{ equipmentId: 'CLERMediumLaser', location: 'Turret' }],
    });
    expect(validateVehicleSourceRules(pureIsWithClanLaser).errors).toEqual([]);

    // Clan single-tech unit checks BOTH techBase equipment (isbpod-registry = 3060)
    const clanWithBothBpod = sparseCombatUnit({
      techBase: TechBase.CLAN,
      metadata: { year: 3054 },
      equipment: [{ equipmentId: 'isbpod-registry', location: 'Body' }],
    });
    expect(validateVehicleSourceRules(clanWithBothBpod).errors).toEqual([
      'Anti-BattleArmor Pods (B-Pods) has intro date of 3060',
    ]);
    expect(validateVehicleSourceRules(clanWithBothBpod, 3055).errors).toEqual(
      [],
    );

    // EI Interface and DNI Cockpit Modification are retrofittable exemptions (TestEntity.java:1495-1497)
    expect(
      vehicleEquipmentIntroYearErrors({
        metadata: { year: 2500 },
        techBase: TechBase.CLAN,
        equipment: [
          { equipmentId: 'Clan EI Interface' },
          { equipmentId: 'DNICockpitModification' },
        ],
      }),
    ).toEqual([]);
  });

  it('checks Patchwork armor (code 7) advancement and deduplicated per-location armors', () => {
    // Patchwork base advancement is 1950 (Entity.java:1819-1829)
    expect(
      vehicleArmorIntroYearErrors({
        year: 1945,
        armorCode: 7,
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);
    expect(
      vehicleArmorIntroYearErrors({
        year: 1944,
        armorCode: 7,
        clan: false,
        mixed: false,
      }),
    ).toEqual(['Patchwork armor has intro date of 1950']);

    // Per-location patchwork armors are checked and deduplicated when provided
    const patchworkUnit = sparseCombatUnit({
      metadata: { year: 3057 },
      armorType: 7,
      patchworkArmors: [
        { armorCode: 2, armorTechLevel: 7 }, // IS Reactive 3063
        { armorCode: 2, armorTechLevel: 7 }, // duplicate location -> reported once
        { armorCode: 0, armorTechLevel: 1 }, // Standard -> skipped
        { armorCode: 22, armorTechLevel: 7 }, // Vehicular Stealth 3067
      ],
    });
    expect(validateVehicleSourceRules(patchworkUnit).errors).toEqual([
      'Reactive armor has intro date of 3063',
      'Vehicular Stealth armor has intro date of 3067',
    ]);
    expect(validateVehicleSourceRules(patchworkUnit, 3062).errors).toEqual([]);
  });

  it('honors sparse editor projections and abstains cleanly on non-finite unit year without override', () => {
    for (const unitType of [
      UnitType.VEHICLE,
      UnitType.VTOL,
      UnitType.SUPPORT_VEHICLE,
    ] as const) {
      const state = {
        ...createDefaultVehicleState({
          name: 'Editor Probe',
          tonnage: 30,
          techBase: TechBase.INNER_SPHERE,
          motionType:
            unitType === UnitType.VTOL
              ? GroundMotionType.VTOL
              : GroundMotionType.TRACKED,
          unitType,
        }),
        ...(unitType === UnitType.SUPPORT_VEHICLE
          ? { usesBarArmor: true }
          : {}),
      };
      const projected = projectEditorVehicleSourceRuleInput(state);
      expect(validateVehicleSourceRules(projected).errors).toEqual([]);
    }

    // Editor mixed-tech projection (no sourceTechnology, techBase='Mixed (IS Chassis)')
    const mixedEditorState = createDefaultVehicleState({
      name: 'Mixed Editor',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.TRACKED,
      unitType: UnitType.VEHICLE,
    });
    const mixedProjected = projectEditorVehicleSourceRuleInput({
      ...mixedEditorState,
      techBaseMode: TechBaseMode.MIXED,
      chassisTechBase: TechBase.INNER_SPHERE,
      year: 2811,
      equipment: [
        {
          equipmentId: 'CLERMediumLaser',
          location: 'Turret' as never,
        },
      ],
    });
    expect(validateVehicleSourceRules(mixedProjected).errors).toEqual([
      'ER Medium Laser (Clan) has intro date of 2817',
    ]);

    // Non-finite unit year with unset/sentinel validationYear abstains instead of false-failing
    const nanYearUnit = sparseCombatUnit({
      metadata: { year: Number.NaN },
      armorType: 2,
      armorTechLevel: 7,
    });
    expect(vehicleIntroYearErrors(nanYearUnit)).toEqual([]);
    expect(vehicleIntroYearErrors(nanYearUnit, -1)).toEqual([]);
    // Explicit positive validationYear still validates even if metadata.year is non-finite
    expect(vehicleIntroYearErrors(nanYearUnit, 3057)).toEqual([
      'Reactive armor has intro date of 3063',
    ]);
    expect(vehicleIntroYearErrors(nanYearUnit, 3058)).toEqual([]);
  });

  it('preserves Java check order (Omni -> Equipment -> Armor -> Engine) in vehicleIntroYearErrors', () => {
    const multiFail = sparseCombatUnit({
      isOmni: true,
      metadata: { year: 2500 },
      techBase: TechBase.INNER_SPHERE,
      sourceTechnology: {
        chassisTechBase: TechBase.INNER_SPHERE,
        isMixedTech: false,
      },
      equipment: [{ equipmentId: 'ISChaffPod', location: 'Front' }], // 3069
      armorType: 2, // Reactive 3063
      armorTechLevel: 7,
      engineType: 4, // Light 3050
      engineRating: 200,
      clanEngine: false,
    });
    expect(validateVehicleSourceRules(multiFail).errors).toEqual([
      'Omni technology has intro date of 3003',
      'Chaff Pod has intro date of 3069',
      'Reactive armor has intro date of 3063',
      '200 Light has intro date of 3050',
    ]);
  });
});
