/**
 * Tests for shared equipment introduction-year checks.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - TestEntity.java:1487-1512,1612-1622
 * - MiscType.java:4979-5030,6232-6265
 * - EquipmentTypeLookup.java:172,174
 * - AmmoType.java:13380,15413
 * - TechAdvancement.java:691-698,784-792
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import {
  appliesToUnitTechSide,
  checkEquipmentIntroductionYears,
  classifyEquipmentTechBase,
  equipmentIntroductionErrors,
  INTRO_YEAR_MARGIN,
  isAmmoExcludedFromIntroYear,
  isIntroducedByValidationYear,
  isRetrofittableIntroExemptEquipment,
  resolveEquipmentIntroYear,
  resolveValidationYears,
} from '../equipmentIntroduction';
import {
  decodeBlkUnitTechnology,
  decodeMtfUnitTechnology,
} from '../unitTechnology';
import {
  INTRO_YEAR_MARGIN as CORE_INTRO_YEAR_MARGIN,
  isIntroducedByValidationYear as coreIsIntroducedByValidationYear,
  resolveValidationYears as coreResolveValidationYears,
} from '../validationYear';

// Owner ruling 2026-11-03. MegaMek 48fcb2f64 TechAdvancement.java:691-699,
// 720-735 chooses the first available phase and applies its own approximation.
// Use real BLK names through production resolution, including IDs shared by ammo.
describe('pinned prototype dates, distinct from production or common dates', () => {
  it.each([
    [
      'ExtendedJumpJetSystem',
      'extended-jump-jet-system',
      3071,
      'MiscType.java:2068-2070',
    ],
    [
      'ProtoMagneticClamp',
      'protomagneticclamp',
      3070,
      'MiscType.java:9404-9408',
    ],
    ['BAUMU', 'umu-ba', 2835, 'MiscType.java:11895-11899'],
    ['CLStreakSRM2', 'clan-streak-srm-2', 2819, 'CLStreakSRM2.java:86-90'],
    ['CLStreakSRM4', 'clan-streak-srm-4', 2819, 'CLStreakSRM4.java:85-89'],
    ['CLStreakSRM6', 'clan-streak-srm-6', 2819, 'CLStreakSRM6.java:84-88'],
  ] as const)(
    '%s maps to %s from %i (%s)',
    (name, id, introductionYear, _source) => {
      const violations = (year: number) =>
        checkEquipmentIntroductionYears({
          equipment: [name],
          clan: true,
          mixed: false,
          years: [year],
        });
      expect(violations(introductionYear - 6)).toEqual([
        expect.objectContaining({ id, introductionYear }),
      ]);
      expect(violations(introductionYear - 5)).toEqual([]);
    },
  );
});

describe('equipmentIntroduction shared re-exports', () => {
  it('re-exports the single validationYear owner symbols', () => {
    expect(INTRO_YEAR_MARGIN).toBe(CORE_INTRO_YEAR_MARGIN);
    expect(resolveValidationYears).toBe(coreResolveValidationYears);
    expect(isIntroducedByValidationYear).toBe(coreIsIntroducedByValidationYear);
  });
});

describe('tech-base classification and BOTH / mixed-tech rules (TestEntity.java:1500-1503)', () => {
  it('classifies canonical catalog and enum tech bases without loose matching', () => {
    expect(classifyEquipmentTechBase('INNER_SPHERE')).toBe('INNER_SPHERE');
    expect(classifyEquipmentTechBase('Inner Sphere')).toBe('INNER_SPHERE');
    expect(classifyEquipmentTechBase('IS')).toBe('INNER_SPHERE');
    expect(classifyEquipmentTechBase('CLAN')).toBe('CLAN');
    expect(classifyEquipmentTechBase('Clan')).toBe('CLAN');
    expect(classifyEquipmentTechBase('BOTH')).toBe('BOTH');
    expect(classifyEquipmentTechBase('ALL')).toBe('BOTH');
    expect(classifyEquipmentTechBase('MIXED_UNKNOWN')).toBeUndefined();
    expect(classifyEquipmentTechBase('Clan-ish')).toBeUndefined();
  });

  it('checks BOTH items on single-tech IS, single-tech Clan, and mixed-tech units', () => {
    expect(appliesToUnitTechSide('BOTH', { clan: false, mixed: false })).toBe(
      true,
    );
    expect(appliesToUnitTechSide('BOTH', { clan: true, mixed: false })).toBe(
      true,
    );
    expect(appliesToUnitTechSide('BOTH', { clan: true, mixed: true })).toBe(
      true,
    );

    // Counterexample #10: clbaheavyflamer-registry has techBase 'BOTH' and intro 3065.
    expect(
      equipmentIntroductionErrors({
        equipment: ['clbaheavyflamer-registry'],
        years: [2500],
        clan: true,
        mixed: false,
      }),
    ).toEqual(['Heavy Flamer [BA] has intro date of 3065']);

    expect(
      equipmentIntroductionErrors({
        equipment: ['clbaheavyflamer-registry'],
        years: [2500],
        clan: false,
        mixed: false,
      }),
    ).toEqual(['Heavy Flamer [BA] has intro date of 3065']);

    expect(
      equipmentIntroductionErrors({
        equipment: ['clbaheavyflamer-registry'],
        years: [3060],
        clan: true,
        mixed: false,
      }),
    ).toEqual([]);

    expect(
      equipmentIntroductionErrors({
        equipment: ['clbaheavyflamer-registry'],
        years: [3059],
        clan: true,
        mixed: false,
      }),
    ).toEqual(['Heavy Flamer [BA] has intro date of 3065']);
  });

  it('skips opposite-side items on single-tech units but checks them on actual mixed-tech units', () => {
    // Clan item on non-mixed IS unit: skipped (IS intro date is DATE_NONE)
    expect(
      equipmentIntroductionErrors({
        equipment: ['CLERMediumLaser'],
        years: [2800],
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);

    // Same Clan item on Mixed (IS Chassis) unit: checked and flagged (catalog intro 2817)
    expect(
      equipmentIntroductionErrors({
        equipment: ['CLERMediumLaser'],
        unitYear: 2800,
        technology: decodeBlkUnitTechnology('Mixed (IS Chassis)', 2800),
      }),
    ).toEqual(['ER Medium Laser (Clan) has intro date of 2817']);

    // IS item on non-mixed Clan unit: skipped
    expect(
      equipmentIntroductionErrors({
        equipment: ['ISChaffPod'],
        years: [3060],
        clan: true,
        mixed: false,
      }),
    ).toEqual([]);

    // Same IS item on Mixed (Clan Chassis) unit: checked and flagged
    expect(
      equipmentIntroductionErrors({
        equipment: ['ISChaffPod'],
        unitYear: 3060,
        technology: decodeMtfUnitTechnology('Mixed (Clan Chassis)', '3'),
      }),
    ).toEqual(['Chaff Pod has intro date of 3069']);
  });

  it('supports dual-side explicit dates using earliest date on mixed-tech (TechAdvancement.java:784-792)', () => {
    const dualSide = {
      id: 'dual-example',
      name: 'Dual Example',
      techBase: 'BOTH',
      isIntroductionYear: 3055,
      clanIntroductionYear: 2850,
    };
    expect(
      resolveEquipmentIntroYear(dualSide, { clan: false, mixed: false }),
    ).toBe(3055);
    expect(
      resolveEquipmentIntroYear(dualSide, { clan: true, mixed: false }),
    ).toBe(2850);
    expect(
      resolveEquipmentIntroYear(dualSide, { clan: false, mixed: true }),
    ).toBe(2850);
    expect(
      resolveEquipmentIntroYear(
        {
          id: 'clan-only-explicit',
          name: 'Clan Only',
          techBase: 'CLAN',
          clanIntroductionYear: 2850,
        },
        { clan: false, mixed: false },
      ),
    ).toBeUndefined();
  });
});

describe('rocket launchers, which have no Clan date (RocketLauncher10.java:87-92)', () => {
  const check = (clan: boolean, mixed: boolean) =>
    equipmentIntroductionErrors({
      equipment: ['rl10', 'rl15', 'rl20'],
      unitYear: 2900,
      clan,
      mixed,
    });

  it('never refuses them in a Clan design', () => {
    expect(check(true, false)).toEqual([]);
  });

  it('still dates them from 3064 in Inner Sphere and mixed designs', () => {
    const errors = [10, 15, 20].map(
      (size) => `Rocket Launcher ${size} has intro date of 3064`,
    );
    expect(check(false, false)).toEqual(errors);
    expect(check(false, true)).toEqual(errors);
    expect(check(true, true)).toEqual(errors);
  });
});

describe('EI/DNI retrofittable exemption (TestEntity.java:1493-1498; MiscType.java:4979-5030,6232-6265)', () => {
  it.each([
    'EIInterface',
    'EI Interface',
    'Enhanced Imaging Interface',
    'Enhanced Imaging (EI) Interface',
    'eiinterface-registry',
    'eiinterface',
    'DNICockpitModification',
    'DNICockpitModification:Head',
    'Direct Neural Interface Cockpit Modification',
    'Direct Neural Interface Cockpit Modification [IS]',
    'IS Direct Neural Interface Cockpit Modification',
  ])('exempts native EI/DNI identity %s', (mount) => {
    expect(isRetrofittableIntroExemptEquipment(mount)).toBe(true);
    expect(
      equipmentIntroductionErrors({
        equipment: [mount],
        years: [2500],
        clan: true,
        mixed: true,
      }),
    ).toEqual([]);
  });

  it.each(['BABattleMechNIU', 'BABattleMechNIU:Body', 'babattlemechniu'])(
    'does NOT exempt BABattleMechNIU (%s) despite conflated legacy display name',
    (mount) => {
      expect(isRetrofittableIntroExemptEquipment(mount)).toBe(false);
      expect(
        equipmentIntroductionErrors({
          equipment: [mount],
          years: [3040],
          clan: false,
          mixed: false,
        }),
      ).toHaveLength(1);
    },
  );

  it('does NOT exempt BattleMech Neural Interface Unit when resolved', () => {
    expect(
      isRetrofittableIntroExemptEquipment('BattleMech Neural Interface Unit'),
    ).toBe(false);
    expect(
      equipmentIntroductionErrors({
        equipment: ['BattleMech Neural Interface Unit'],
        years: [3040],
        clan: false,
        mixed: false,
        resolve: () => ({
          id: 'babattlemechniu',
          name: 'BattleMech Neural Interface Unit',
          techBase: 'INNER_SPHERE',
          introductionYear: 3052,
        }),
      }),
    ).toEqual(['BattleMech Neural Interface Unit has intro date of 3052']);
  });

  it('rejects loose substring matches that are not native EI/DNI identities', () => {
    const fakeResolver = (name: string) => ({
      id: name.toLowerCase(),
      name,
      techBase: 'BOTH',
      introductionYear: 3100,
    });
    expect(
      equipmentIntroductionErrors({
        equipment: ['CustomDNICockpitSensor', 'EI-Interface-Scanner'],
        years: [2500],
        clan: false,
        mixed: false,
        resolve: fakeResolver,
      }),
    ).toEqual([
      'CustomDNICockpitSensor has intro date of 3100',
      'EI-Interface-Scanner has intro date of 3100',
    ]);
  });
});

describe('ammunition exclusion (TestEntity.java:1490)', () => {
  it.each([
    'IS Ammo LRM-10',
    'CLAPGaussRifle Ammo (12)',
    'IS Ammo SRTorpedo-6',
    'Coolant Pod',
    'IS Coolant Pod',
    'Clan Coolant Pod',
    'ISC3Sensors',
    'C3 Remote Sensors',
    'Narc Pods',
    'iNarc ECM Pods',
  ])('excludes pinned AmmoType mount %s', (mount) => {
    expect(isAmmoExcludedFromIntroYear(mount)).toBe(true);
    expect(
      equipmentIntroductionErrors({
        equipment: [mount],
        years: [2000],
        clan: false,
        mixed: true,
      }),
    ).toEqual([]);
  });

  it('excludes custom-resolved entries with EquipmentCategory.AMMUNITION', () => {
    expect(
      equipmentIntroductionErrors({
        equipment: ['custom-shell'],
        years: [2000],
        clan: false,
        mixed: false,
        resolve: () => ({
          id: 'custom-shell',
          name: 'Custom Shell',
          category: EquipmentCategory.AMMUNITION,
          techBase: 'INNER_SPHERE',
          introductionYear: 3100,
        }),
      }),
    ).toEqual([]);
  });

  it('does NOT exclude non-ammo pod weapons or mangle b-pod mount IDs', () => {
    expect(isAmmoExcludedFromIntroYear('ISBPod')).toBe(false);
    expect(isAmmoExcludedFromIntroYear('b-pod')).toBe(false);
    expect(isAmmoExcludedFromIntroYear('Anti-BattleArmor Pods (B-Pods)')).toBe(
      false,
    );
    expect(isAmmoExcludedFromIntroYear('ISChaffPod')).toBe(false);
    expect(isAmmoExcludedFromIntroYear('antipersonnelpod')).toBe(false);

    // Direct b-pod ID must not be stripped by b- mount marker prefix; ISBPod dedupes to b-pod.
    expect(
      equipmentIntroductionErrors({
        equipment: [
          'b-pod',
          'ISBPod',
          'isbpod-registry',
          'ISChaffPod',
          'antipersonnelpod',
        ],
        years: [2500],
        clan: false,
        mixed: false,
      }),
    ).toEqual([
      'B-Pod has intro date of 3063',
      'Anti-BattleArmor Pods (B-Pods) has intro date of 3060',
      'Chaff Pod has intro date of 3069',
      'Anti-Personnel Pods (A-Pods) has intro date of 3055',
    ]);
  });
});

describe('validationYear, originalBuildYear, decorators, deduplication, and structured output', () => {
  it('resolves validationYear, campaignYear fallback, sentinels, and originalBuildYear', () => {
    // Chaff Pod intro = 3069 -> needs year >= 3064 with margin 5.
    // Explicit validationYear = -1 must honor unitYear (3050), NOT campaignYear (3080).
    expect(
      equipmentIntroductionErrors({
        equipment: ['(R) ISChaffPod:OMNI', '(B) ISChaffPod'],
        unitYear: 3050,
        validationYear: -1,
        campaignYear: 3080,
        clan: false,
        mixed: false,
      }),
    ).toEqual(['Chaff Pod has intro date of 3069']);

    // Positive validationYear overrides unitYear
    expect(
      equipmentIntroductionErrors({
        equipment: ['ISChaffPod'],
        unitYear: 3050,
        validationYear: 3064,
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);

    // Positive originalBuildYear satisfies component intro date
    expect(
      equipmentIntroductionErrors({
        equipment: ['ISChaffPod'],
        unitYear: 3050,
        originalBuildYear: 3064,
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);

    // Omitted validationYear honors positive campaignYear fallback
    expect(
      equipmentIntroductionErrors({
        equipment: ['ISChaffPod'],
        unitYear: 3050,
        campaignYear: 3064,
        clan: false,
        mixed: false,
      }),
    ).toEqual([]);

    // Custom margin = 0 enforces exact date boundary
    expect(
      equipmentIntroductionErrors({
        equipment: ['ISChaffPod'],
        unitYear: 3068,
        margin: 0,
        clan: false,
        mixed: false,
      }),
    ).toEqual(['Chaff Pod has intro date of 3069']);
  });

  it('strips BattleArmor location/qualifier decorators and returns structured violations', () => {
    expect(
      checkEquipmentIntroductionYears({
        equipment: ['CLBAERMicroLaser:RA:DWP', 'CLBAERMicroLaser:LA'],
        unitYear: 2860,
        clan: true,
        mixed: false,
      }),
    ).toEqual([
      {
        id: 'clbaermicrolaser-registry',
        name: 'ER Micro Laser',
        introductionYear: 3050,
        message: 'ER Micro Laser has intro date of 3050',
      },
    ]);
  });
});
