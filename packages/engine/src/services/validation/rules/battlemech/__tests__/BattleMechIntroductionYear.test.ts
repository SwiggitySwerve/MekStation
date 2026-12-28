import type { IEquipmentItem } from '@/types/equipment/EquipmentItem';
import type {
  IUnitValidationResult,
  IValidatableUnit,
} from '@/types/validation/UnitValidationInterfaces';

import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase, RulesLevel, Era } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const mace: IEquipmentItem = {
  id: 'mace',
  name: 'Mace',
  category: EquipmentCategory.PHYSICAL_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 1,
  criticalSlots: 1,
  costCBills: 0,
  battleValue: 0,
  introductionYear: 3061,
};
function unit(overrides: Partial<IValidatableUnit> = {}): IValidatableUnit {
  return {
    id: 'date-test',
    name: 'date-test',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3053,
    era: Era.CLAN_INVASION,
    weight: 50,
    cost: 0,
    battleValue: 0,
    ...overrides,
  };
}
function withEquipment(equipment = mace): Partial<IValidatableUnit> {
  return {
    mountedEquipment: [{ equipmentId: equipment.id, weight: 1 }],
    equipmentCatalog: [equipment],
  };
}
/** What the rule says about the design's own year; it only warns. */
function yearWarnings(result: IUnitValidationResult) {
  return result.results.find((r) => r.ruleId === 'VAL-BM-011')?.warnings ?? [];
}
function check(
  overrides: Partial<IValidatableUnit>,
  campaignYear?: number,
  validationYear?: number,
) {
  initializeUnitValidationRules();
  const result = validateUnit(unit(overrides), {
    campaignYear,
    validationYear,
  });
  return {
    overallValid: result.isValid,
    results: result.results,
    eraErrors:
      result.results.find((r) => r.ruleId === 'VAL-UNIV-011')?.errors ?? [],
    introWarnings: yearWarnings(result),
    isValid: yearWarnings(result).length === 0,
  };
}

// MegaMek 48fcb2f64 TestEntity.java:1471-1622; no chassis-name exceptions.
describe('BattleMech component introduction years', () => {
  // MiscType.java:10059-10060 and TechAdvancement.java:95,691-698,720-731
  // put the approximate 3028 prototype at 3023. TestEntity.java:1620-1622
  // then applies its own five-year tolerance.
  it.each([
    [3017, false],
    [3018, true],
  ] as const)('checks TSM against the validation year %i', (year, valid) => {
    const tsm = {
      ...mace,
      id: 'tsm',
      name: 'Triple Strength Myomer',
      category: EquipmentCategory.MISC_EQUIPMENT,
      introductionYear: 3050,
    };
    const result = check(withEquipment(tsm), year);
    expect(result.isValid).toBe(valid);
    if (!valid) {
      const rule = result.results.find(
        (entry) => entry.ruleId === 'VAL-BM-011',
      );
      expect(rule?.warnings).toContainEqual(
        expect.objectContaining({
          message: expect.stringContaining(
            'Triple Strength Myomer exists from 3023, ',
          ),
        }),
      );
    }
    expect(tsm.introductionYear).toBe(3050);
  });

  it.each([
    ['industrial-tsm', TechBase.INNER_SPHERE],
    ['prototype-triple-strength-myomer', TechBase.INNER_SPHERE],
    ['tsm', TechBase.CLAN],
  ] as const)(
    'keeps the separate catalog date for %s on %s',
    (id, techBase) => {
      const equipment = { ...mace, id, techBase, introductionYear: 3045 };
      const design = { ...withEquipment(equipment), techBase };
      expect(check(design, 3039).isValid).toBe(false);
      expect(check(design, 3040).isValid).toBe(true);
    },
  );

  it('reads corrected catalog dates on every validation without a code change', () => {
    const loadout = {
      introductionYear: 3040,
      mountedEquipment: [{ equipmentId: 'claw', weight: 1 }],
    };
    expect(
      check({
        ...loadout,
        equipmentCatalog: [{ ...mace, id: 'claw', introductionYear: 3050 }],
      }).isValid,
    ).toBe(false);
    expect(
      check({
        ...loadout,
        equipmentCatalog: [{ ...mace, id: 'claw', introductionYear: 3045 }],
      }).isValid,
    ).toBe(true);
  });
  // Engine.java:808-938 (MegaMek 48fcb2f64); above 400 an engine is Large (:259).
  it.each([
    [EngineType.STANDARD, 400, TechBase.INNER_SPHERE, 2100],
    [EngineType.STANDARD, 405, TechBase.INNER_SPHERE, 2630],
    [EngineType.XL_IS, 400, TechBase.INNER_SPHERE, 2556],
    [EngineType.XL_IS, 405, TechBase.INNER_SPHERE, 2630],
    [EngineType.XL_CLAN, 400, TechBase.CLAN, 2819],
    [EngineType.XL_CLAN, 405, TechBase.CLAN, 2845],
    [EngineType.LIGHT, 400, TechBase.INNER_SPHERE, 3050],
    [EngineType.LIGHT, 405, TechBase.INNER_SPHERE, 3059],
    [EngineType.XXL, 400, TechBase.INNER_SPHERE, 3055],
    [EngineType.XXL, 405, TechBase.INNER_SPHERE, 2630],
    [EngineType.XXL_CLAN, 400, TechBase.CLAN, 3030],
    [EngineType.COMPACT, 400, TechBase.INNER_SPHERE, 3055],
  ] as const)(
    '%s rated %i on a %s design dates from %i',
    (engineType, engineRating, techBase, date) => {
      const design = { engineType, engineRating, techBase };
      const early = check({ ...design, introductionYear: date - 6 });
      expect(early.introWarnings.map((error) => error.message)).toEqual([
        expect.stringContaining(
          `exists from ${date}, this design is from ${date - 6}`,
        ),
      ]);
      expect(check({ ...design, introductionYear: date - 5 }).isValid).toBe(
        true,
      );
    },
  );
  it('has no date for an Inner Sphere engine in a Clan design', () => {
    // TechAdvancement.getIntroductionDate(true) is DATE_NONE for a light engine.
    const design = {
      engineType: EngineType.LIGHT,
      engineRating: 300,
      techBase: TechBase.CLAN,
      introductionYear: 2900,
    };
    expect(check(design).isValid).toBe(true);
    expect(check({ ...design, techBaseMode: TechBaseMode.MIXED }).isValid).toBe(
      false,
    );
  });
  it('rejects the Zeus X ZEU-X composite structure', () => {
    expect(
      check({
        introductionYear: 3054,
        internalStructureType: InternalStructureType.COMPOSITE,
      }).isValid,
    ).toBe(false);
  });
  it('rejects the Cougar-XR Clan small cockpit', () => {
    expect(
      check({
        introductionYear: 3071,
        techBase: TechBase.CLAN,
        cockpitType: CockpitType.SMALL,
      }).isValid,
    ).toBe(false);
  });
  it.each([
    [3055, false],
    [3056, true],
    [3061, true],
  ])('uses the inclusive five-year margin at %i', (introductionYear, valid) => {
    expect(
      check({
        introductionYear,
        ...withEquipment(),
      }).isValid,
    ).toBe(valid);
  });
  it('uses the explicit validation year when supplied (TestEntity.java:1613)', () => {
    expect(
      check({ internalStructureType: InternalStructureType.COMPOSITE }, 3100)
        .isValid,
    ).toBe(true);
  });
  it('uses IS small-cockpit dates for mixed-tech Clan designs', () => {
    expect(
      check({
        introductionYear: 3055,
        techBase: TechBase.CLAN,
        techBaseMode: TechBaseMode.MIXED,
        cockpitType: CockpitType.SMALL,
      }).isValid,
    ).toBe(true);
  });
  it.each([
    [EquipmentCategory.AMMUNITION, true],
    [EquipmentCategory.ELECTRONICS, false],
  ])(
    'skips actual ammunition, not equipment whose name contains ammo (%s)',
    (category, valid) => {
      expect(
        check(withEquipment({ ...mace, id: 'ammo-controller', category }))
          .isValid,
      ).toBe(valid);
    },
  );
  it.each([
    'ei-interface',
    'eiinterface-registry',
    'DNICockpitModification',
    'dni-cockpit-modification',
  ])('skips retrofittable %s (TestEntity.java:1493-1497)', (id) => {
    expect(check(withEquipment({ ...mace, id })).isValid).toBe(true);
  });
  it('does NOT mis-exempt BABattleMechNIU despite conflated display name (MiscType.java:4979-5000)', () => {
    const baNiu: IEquipmentItem = {
      ...mace,
      id: 'babattlemechniu',
      name: 'Direct Neural Interface Cockpit Modification',
      category: EquipmentCategory.MISC_EQUIPMENT,
      introductionYear: 3061,
    };
    const res = check(withEquipment(baNiu));
    expect(res.isValid).toBe(false);
    expect(res.introWarnings).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining(
          'Direct Neural Interface Cockpit Modification exists from 3061, ',
        ),
      }),
    );
  });
  it('routes explicit validationYear independently from campaignYear without triggering VAL-UNIV-011', () => {
    // Explicit validationYear 3056 passes 3061 mace on 3053 design without era failure
    const relaxed = check(withEquipment(), undefined, 3056);
    expect(relaxed.isValid).toBe(true);
    expect(relaxed.eraErrors).toEqual([]);

    // Explicit validationYear < unit.introductionYear tightens component check only; never fails VAL-UNIV-011
    const tightened = check(
      { introductionYear: 3061, ...withEquipment() },
      undefined,
      3055,
    );
    expect(tightened.isValid).toBe(false);
    expect(tightened.eraErrors).toEqual([]);

    // Explicit validationYear < unit.introductionYear on a unit with older components stays valid
    const validLowerGameYear = check(
      {
        introductionYear: 3060,
        ...withEquipment({ ...mace, introductionYear: 3025 }),
      },
      undefined,
      3040,
    );
    expect(validLowerGameYear.isValid).toBe(true);
    expect(validLowerGameYear.eraErrors).toEqual([]);
  });
  it('honors explicit validationYear <= 0 sentinel over positive campaignYear (TestEntity.java:1613)', () => {
    const sentinelMinusOne = check(withEquipment(), 3100, -1);
    expect(sentinelMinusOne.isValid).toBe(false);
    expect(sentinelMinusOne.eraErrors).toEqual([]);

    const sentinelZero = check(withEquipment(), 3100, 0);
    expect(sentinelZero.isValid).toBe(false);
    expect(sentinelZero.eraErrors).toEqual([]);
  });
  it('prevents campaign sentinel -1 and 0 from triggering VAL-UNIV-011 while preserving positive campaignYear', () => {
    const validUnit = {
      introductionYear: 2954,
      era: Era.LATE_SUCCESSION_WARS,
      ...withEquipment({ ...mace, introductionYear: 2950 }),
    };
    const sentinelNeg = check(validUnit, -1);
    expect(sentinelNeg.isValid).toBe(true);
    expect(sentinelNeg.eraErrors).toEqual([]);

    const sentinelZero = check(validUnit, 0);
    expect(sentinelZero.isValid).toBe(true);
    expect(sentinelZero.eraErrors).toEqual([]);

    const genuineTooEarly = check(validUnit, 2950);
    expect(genuineTooEarly.eraErrors).toHaveLength(1);
    expect(genuineTooEarly.overallValid).toBe(false);
  });
  it('honors originalBuildYear alongside unit introductionYear (TestEntity.java:1614-1622)', () => {
    expect(
      check({
        introductionYear: 3053,
        originalBuildYear: 3056,
        ...withEquipment(),
      }).isValid,
    ).toBe(true);
    expect(
      check({
        introductionYear: 3053,
        originalBuildYear: 3055,
        ...withEquipment(),
      }).isValid,
    ).toBe(false);
    expect(
      check({
        introductionYear: 3053,
        originalBuildYear: -1,
        ...withEquipment(),
      }).isValid,
    ).toBe(false);
  });
  it('evaluates BOTH techBase equipment on single-tech IS and Clan BattleMechs', () => {
    const bothItem: IEquipmentItem = {
      ...mace,
      id: 'custom-both-item',
      name: 'Shared Probe',
      techBase: 'BOTH' as TechBase,
      introductionYear: 3061,
    };
    expect(
      check({ techBase: TechBase.INNER_SPHERE, ...withEquipment(bothItem) })
        .isValid,
    ).toBe(false);
    expect(
      check({ techBase: TechBase.CLAN, ...withEquipment(bothItem) }).isValid,
    ).toBe(false);

    // Real catalog BOTH item whose EquipmentConverters techBase collapsed to INNER_SPHERE
    const bPod: IEquipmentItem = {
      ...mace,
      id: 'isbpod-registry',
      name: 'Anti-BattleArmor Pods (B-Pods)',
      techBase: TechBase.INNER_SPHERE,
      introductionYear: 3060,
    };
    expect(
      check({
        introductionYear: 3054,
        techBase: TechBase.CLAN,
        ...withEquipment(bPod),
      }).isValid,
    ).toBe(false);
    expect(
      check({
        introductionYear: 3055,
        techBase: TechBase.CLAN,
        ...withEquipment(bPod),
      }).isValid,
    ).toBe(true);
  });
  it('validates Omni technology introduction year for IS, Clan, Mixed, and UnitType.OMNIMECH (TestEntity.java:1477-1486)', () => {
    // IS Omni: 3052 -> 3046 invalid, 3047 valid
    const isFail = check({
      introductionYear: 3046,
      techBase: TechBase.INNER_SPHERE,
      isOmni: true,
    });
    expect(isFail.isValid).toBe(false);
    expect(isFail.introWarnings).toContainEqual(
      expect.objectContaining({
        message: 'Omni technology exists from 3052, this design is from 3046',
      }),
    );
    expect(
      check({
        introductionYear: 3047,
        techBase: TechBase.INNER_SPHERE,
        isOmni: true,
      }).isValid,
    ).toBe(true);

    // Clan Omni: 2849 (2854 approx - 5) -> 2843 invalid, 2844 valid
    const clanFail = check({
      introductionYear: 2843,
      techBase: TechBase.CLAN,
      isOmni: true,
    });
    expect(clanFail.isValid).toBe(false);
    expect(clanFail.introWarnings).toContainEqual(
      expect.objectContaining({
        message: 'Omni technology exists from 2849, this design is from 2843',
      }),
    );
    expect(
      check({
        introductionYear: 2844,
        techBase: TechBase.CLAN,
        isOmni: true,
      }).isValid,
    ).toBe(true);

    // Mixed IS-chassis Omni uses Clan/Mixed Omni date (2849)
    expect(
      check({
        introductionYear: 2843,
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        isOmni: true,
      }).isValid,
    ).toBe(false);
    expect(
      check({
        introductionYear: 2844,
        techBase: TechBase.INNER_SPHERE,
        techBaseMode: TechBaseMode.MIXED,
        isOmni: true,
      }).isValid,
    ).toBe(true);

    // Sparse UnitType.OMNIMECH without explicit isOmni flag
    expect(
      check({
        unitType: UnitType.OMNIMECH,
        introductionYear: 3046,
        techBase: TechBase.INNER_SPHERE,
      }).isValid,
    ).toBe(false);
  });
  it('handles sparse IValidatableUnit inputs cleanly without guessing catalog dates', () => {
    const sparse = check({
      introductionYear: 3025,
      mountedEquipment: [{ equipmentId: 'unknown-sparse-id', weight: 1 }],
      equipmentCatalog: undefined,
    });
    expect(sparse.isValid).toBe(true);
    expect(sparse.eraErrors).toEqual([]);
  });
  it('uses a component date only on its tech side unless mixed', () => {
    const overrides = {
      ...withEquipment(),
      techBase: TechBase.CLAN,
    };
    expect(check(overrides).isValid).toBe(true);
    expect(
      check({ ...overrides, techBaseMode: TechBaseMode.MIXED }).isValid,
    ).toBe(false);
  });
  it('leaves the years to the campaign in a campaign refit', () => {
    const small = unit({
      cockpitType: CockpitType.SMALL,
      introductionYear: 3025,
    });
    const said = (campaignPartLimits?: readonly string[]) => {
      const { errors = [], warnings = [] } =
        validateUnit(small, { campaignPartLimits }).results.find(
          ({ ruleId }) => ruleId === 'VAL-BM-011',
        ) ?? {};
      return [errors, warnings].map((list) =>
        list.map(({ message }) => message),
      );
    };
    initializeUnitValidationRules();
    expect(said()).toEqual([[], [expect.stringContaining('exists from')]]);
    expect(said([])).toEqual([[], []]);
    expect(said(['No small cockpit.'])).toEqual([['No small cockpit.'], []]);
  });
  it("names the year asked for, when that is not the design's", () => {
    const early = check(
      {
        techBase: TechBase.INNER_SPHERE,
        isOmni: true,
        introductionYear: 3060,
      },
      3046,
    );
    expect(early.introWarnings.map(({ message }) => message)).toEqual([
      'Omni technology exists from 3052, the check is for 3046',
    ]);
  });
  // Reactive armor is from 3063 for the Inner Sphere and 3065 for the Clans
  // (ArmorType.java via getJavaArmorTechProgression).
  it('dates armor that differs by location on its own side', () => {
    const said = (
      overrides: Partial<IValidatableUnit>,
      techBaseByLocation?: Record<string, 'CLAN' | 'INNER_SPHERE'>,
    ) =>
      check({
        introductionYear: 3059,
        patchworkArmor: {
          typeByLocation: { LEFT_ARM: 2, RIGHT_ARM: 2, HEAD: 0 },
          techBaseByLocation,
        },
        ...overrides,
      } as Partial<IValidatableUnit>).introWarnings.map(
        ({ message }) => message,
      );
    const clanReactive = [
      'Reactive exists from 3065, this design is from 3059',
    ];

    // Without a side, the armor is the design's own.
    expect(said({})).toEqual([]);
    expect(said({ techBase: TechBase.CLAN })).toEqual(clanReactive);
    // Both sides on one design: the later one is still reported.
    expect(
      said(
        { techBaseMode: TechBaseMode.MIXED },
        { LEFT_ARM: 'CLAN', RIGHT_ARM: 'INNER_SPHERE' },
      ),
    ).toEqual(clanReactive);
  });
  it('does not apply the mech rule to vehicles', () => {
    expect(
      check({
        unitType: UnitType.VEHICLE,
        internalStructureType: InternalStructureType.COMPOSITE,
      }).results.some((r) => r.ruleId === 'VAL-BM-011'),
    ).toBe(false);
  });
});
