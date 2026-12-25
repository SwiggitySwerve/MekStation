/**
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 armor tech
 * progression and introduction-date parity tests across all source armor codes
 * (EquipmentType.T_ARMOR_* 0..51).
 */
import { RulesLevel } from '../../enums/RulesLevel';
import {
  JAVA_APPROXIMATE_MARGIN,
  JAVA_DATE_ES,
  JAVA_DATE_PS,
  JAVA_PATCHWORK_ARMOR_CODE,
  getJavaArmorTechProgression,
  javaArmorIntroduction,
  javaPatchworkArmorIntroduction,
  resolveTechProgressionIntroDate,
} from '../ArmorIntroduction';
import { javaArmorIntroduction as reexportedJavaArmorIntroduction } from '../ArmorType';
import { isSupportBarRating } from '../SupportArmorCodes';

/** ArmorType.of introduction, composed from the two live owners. */
function armorTypeIntroduction(
  code: number,
  clanArmor: boolean,
  clanUnit: boolean,
  mixed: boolean,
) {
  const progression = getJavaArmorTechProgression(code, clanArmor);
  if (!progression) return undefined;
  const year = resolveTechProgressionIntroDate(progression, clanUnit, mixed);
  return year === undefined ? undefined : { name: progression.name, year };
}

describe('ArmorIntroduction API preservation and constants', () => {
  it('re-exports javaArmorIntroduction from ArmorType.ts without breaking identity', () => {
    expect(reexportedJavaArmorIntroduction).toBe(javaArmorIntroduction);
  });

  it('pins MegaMek ITechnology and TechAdvancement date constants', () => {
    expect(JAVA_DATE_PS).toBe(1950);
    expect(JAVA_DATE_ES).toBe(2100);
    expect(JAVA_APPROXIMATE_MARGIN).toBe(5);
    expect(JAVA_PATCHWORK_ARMOR_CODE).toBe(7);
  });
});

describe('resolveTechProgressionIntroDate (TechAdvancement.java:691-699,720-735,781-789)', () => {
  it('picks prototype before production before common and subtracts 5 when approximate', () => {
    expect(
      resolveTechProgressionIntroDate(
        {
          is: {
            prototype: { year: 2557, approximate: true },
            production: { year: 2571 },
          },
        },
        false,
        false,
      ),
    ).toBe(2552);

    expect(
      resolveTechProgressionIntroDate(
        {
          clan: {
            production: { year: 2868, approximate: true },
            common: { year: 3054 },
          },
        },
        true,
        false,
      ),
    ).toBe(2863);

    expect(
      resolveTechProgressionIntroDate(
        { clan: { common: { year: 2470 } } },
        true,
        false,
      ),
    ).toBe(2470);
  });

  it('follows TechAdvancement.getIntroductionDate() phase priority on mixed tech', () => {
    // Mixed-tech checks earliest prototype across both sides before checking production.
    const progression = {
      is: { production: { year: 2500 } },
      clan: { prototype: { year: 2800 }, production: { year: 2810 } },
    };
    expect(resolveTechProgressionIntroDate(progression, false, false)).toBe(
      2500,
    );
    expect(resolveTechProgressionIntroDate(progression, true, false)).toBe(
      2800,
    );
    expect(resolveTechProgressionIntroDate(progression, false, true)).toBe(
      2800,
    );
  });

  it('returns undefined when the requested side has no date (DATE_NONE)', () => {
    const isOnly = { is: { prototype: { year: 3050 } } };
    expect(
      resolveTechProgressionIntroDate(isOnly, true, false),
    ).toBeUndefined();
    expect(resolveTechProgressionIntroDate(isOnly, true, true)).toBe(3050);
    expect(resolveTechProgressionIntroDate({}, false, true)).toBeUndefined();
  });
});

describe('Battle Armor source armor codes (28..38, ArmorType.java:1421-1835)', () => {
  it.each([
    // [code, clanArmor, clanUnit, mixed, expectedName, expectedYear]
    [28, false, false, false, 'BA Standard (Basic)', 2675], // :1432 (2680 approx)
    [28, false, true, false, 'BA Standard (Basic)', 2675], // :1434 (TechBase.ALL)
    [28, true, true, false, 'BA Standard (Basic)', 2863], // :1460 (prod 2868 approx)
    [28, true, false, true, 'BA Standard (Basic)', 2863], // mixed picks Clan side
    [29, false, false, false, 'BA Standard (Prototype)', 3050], // :1481
    [30, false, false, false, 'BA Advanced', 3057], // :1505 (prod 3057, no proto)
    [31, false, false, false, 'BA Stealth (Basic)', 2695], // :1577 (2700 approx)
    [31, true, true, false, 'BA Stealth (Basic)', 3054], // :1602 (common only)
    [32, false, false, false, 'BA Stealth (Standard)', 2705], // :1625 (2710 approx)
    [32, true, true, false, 'BA Stealth (Standard)', 3055], // :1651 (common only)
    [33, false, false, false, 'BA Stealth (Improved)', 3050], // :1675 (3055 approx)
    [33, true, true, false, 'BA Stealth (Improved)', 3058], // :1701 (prod 3058)
    [34, false, false, false, 'BA Stealth (Prototype)', 3050], // :1553
    // ArmorType.java:1544 adds "Clan BA Stealth (Prototype)" lookup alias on IS prototype.
    [34, true, false, false, 'BA Stealth (Prototype)', 3050],
    [34, true, true, true, 'BA Stealth (Prototype)', 3050],
    [35, true, true, false, 'BA Fire Resistant', 3047], // :1528 (3052 approx)
    [36, false, false, false, 'BA Mimetic', 3053], // :1724 (3058 approx)
    [37, false, false, false, 'BA Laser Reflective (Reflec/Glazed)', 3074], // :1799
    [37, true, true, false, 'BA Laser Reflective (Reflec/Glazed)', 3074], // :1824
    [38, false, false, false, 'BA Reactive (Blazer)', 3075], // :1748
    [38, true, true, false, 'BA Reactive (Blazer)', 3075], // :1773
  ] as const)(
    'code=%i clanArmor=%s clanUnit=%s mixed=%s -> %s (%i)',
    (code, clanArmor, clanUnit, mixed, name, year) => {
      expect(javaArmorIntroduction(code, clanArmor, clanUnit, mixed)).toEqual({
        name,
        year,
      });
    },
  );

  it('returns undefined in TestEntity lookup for unregistered BA side variants or DATE_NONE side', () => {
    // Clan-only Fire Resistant (35) has no "IS BA Fire Resistant" lookup
    expect(javaArmorIntroduction(35, false, true, false)).toBeUndefined();
    // IS-only BA armors have no "Clan ..." lookup (except 34)
    expect(javaArmorIntroduction(29, true, false, false)).toBeUndefined();
    expect(javaArmorIntroduction(30, true, false, false)).toBeUndefined();
    expect(javaArmorIntroduction(36, true, false, false)).toBeUndefined();
    // Code 34 clanArmor=true hits IS prototype, which has DATE_NONE on Clan non-mixed unit
    expect(javaArmorIntroduction(34, true, true, false)).toBeUndefined();
    // Clan BA Standard (28:clan) has DATE_NONE on IS non-mixed unit
    expect(javaArmorIntroduction(28, true, false, false)).toBeUndefined();
  });
});

describe('Aerospace and Capital source armor codes (11-13, 19-21, 27, 39-41)', () => {
  it.each([
    [11, false, false, false, 'Ferro-Carbide', 2545], // :1273 (2550 approx)
    [11, true, true, false, 'Ferro-Carbide', 2545], // :1295 (2550 approx)
    [12, false, false, false, 'Lamellor Ferro-Carbide', 2595], // :1317 (2600 approx)
    [12, false, true, false, 'Lamellor Ferro-Carbide', 2595], // :1318 (TechBase.ALL)
    [12, true, true, false, 'Lamellor Ferro-Carbide', 2595], // :1339 (2600 approx)
    [13, false, false, false, 'Improved Ferro-Aluminum', 2495], // :1227 (2500 approx)
    [13, true, true, false, 'Improved Ferro-Aluminum', 2500], // :1251 (2500 exact!)
    [19, false, false, false, 'Ferro-Aluminum', 2557], // :559
    [19, true, true, false, 'Ferro-Aluminum', 2815], // :585 (2820 approx)
    [20, false, false, false, 'Heavy Ferro-Aluminum', 3051], // :633 (3056 approx)
    [21, false, false, false, 'Light Ferro-Aluminum', 3050], // :609 (3055 approx)
    [27, false, false, false, 'Prototype Ferro-Aluminum', 2552], // :658 (2557 approx)
    [39, false, false, false, 'Primitive Fighter', 2100], // :779 (DATE_ES)
    [40, false, false, false, 'Primitive Aerospace', 2100], // :1363 (DATE_ES)
    [41, false, false, false, 'Standard Aerospace', 2455], // :1181 (2460 approx)
    [41, true, true, false, 'Standard Aerospace', 2470], // :1203 (common only)
  ] as const)(
    'code=%i clanArmor=%s clanUnit=%s mixed=%s -> %s (%i)',
    (code, clanArmor, clanUnit, mixed, name, year) => {
      expect(javaArmorIntroduction(code, clanArmor, clanUnit, mixed)).toEqual({
        name,
        year,
      });
    },
  );

  it('respects IS-only techBase on IS Ferro-Aluminum (19) unlike IS Ferro-Fibrous (1)', () => {
    expect(javaArmorIntroduction(19, false, true, false)).toBeUndefined();
    expect(javaArmorIntroduction(1, false, true, false)).toEqual({
      name: 'Ferro-Fibrous',
      year: 2557,
    });
  });
});

describe('ProtoMek source armor codes (18, 42, ArmorType.java:1376-1419)', () => {
  it('resolves Clan Standard ProtoMech (42) and Clan EDP (18)', () => {
    expect(javaArmorIntroduction(42, true, true, false)).toEqual({
      name: 'Standard ProtoMech',
      year: 3050,
    });
    expect(javaArmorIntroduction(42, true, false, true)).toEqual({
      name: 'Standard ProtoMech',
      year: 3050,
    });
    expect(javaArmorIntroduction(42, false, true, false)).toBeUndefined();

    expect(javaArmorIntroduction(18, true, true, false)).toEqual({
      name: 'Electric Discharge ProtoMech',
      year: 3066,
    });
    expect(javaArmorIntroduction(18, false, true, false)).toBeUndefined();
    // ArmorType.of(42, false) falls back to Clan variant per ArmorType.java:77-79
    expect(armorTypeIntroduction(42, false, true, false)).toEqual({
      name: 'Standard ProtoMech',
      year: 3050,
    });
  });
});

describe('Support Vehicle BAR source armor codes (43..51, ArmorType.java:1837-2063)', () => {
  it('returns undefined in TestEntity lookup (IS/Clan BAR N Armor not registered in EquipmentType)', () => {
    for (let code = 43; code <= 51; code += 1) {
      expect(javaArmorIntroduction(code, false, false, false)).toBeUndefined();
      expect(javaArmorIntroduction(code, true, true, false)).toBeUndefined();
    }
  });

  it.each([
    [43, 2, 'BAR 2 Armor', 1950],
    [44, 3, 'BAR 3 Armor', 1950],
    [45, 4, 'BAR 4 Armor', 1950],
    [46, 5, 'BAR 5 Armor', 2100],
    [47, 6, 'BAR 6 Armor', 2100],
    [48, 7, 'BAR 7 Armor', 2245],
    [49, 8, 'BAR 8 Armor', 2415],
    [50, 9, 'BAR 9 Armor', 2415],
    [51, 10, 'BAR 10 Armor', 2415],
  ] as const)(
    'code=%i (BAR %i) resolves in ArmorType.of -> %s (%i)',
    (code, _bar, name, year) => {
      expect(armorTypeIntroduction(code, false, false, false)).toEqual({
        name,
        year,
      });
      expect(armorTypeIntroduction(code, true, true, false)).toEqual({
        name,
        year,
      });
    },
  );

  it('rejects out-of-range BAR values', () => {
    expect(isSupportBarRating(1)).toBe(false);
    expect(isSupportBarRating(11)).toBe(false);
    expect(isSupportBarRating(2.5)).toBe(false);
  });
});

describe('Mech/Vehicle missing armors, Standard, Patchwork, and Industrial collision', () => {
  it.each([
    [9, false, false, false, 'Ferro-Fibrous Prototype', 2552],
    [10, false, false, false, 'Commercial', 2285],
    [10, true, true, false, 'Commercial', 2285],
    [15, false, false, false, 'Heavy Industrial', 2460],
    [15, true, true, false, 'Heavy Industrial', 2460],
    [17, false, false, false, 'Primitive', 2100],
    [23, false, false, false, 'Anti-Penetrative Ablation', 3095],
    [24, false, false, false, 'Heat-Dissipating', 3110],
    [24, true, true, false, 'Heat-Dissipating', 3110],
    [25, false, false, false, 'Impact-Resistant', 3085],
  ] as const)(
    'code=%i clanArmor=%s clanUnit=%s mixed=%s -> %s (%i)',
    (code, clanArmor, clanUnit, mixed, name, year) => {
      expect(javaArmorIntroduction(code, clanArmor, clanUnit, mixed)).toEqual({
        name,
        year,
      });
    },
  );

  it('captures TestEntity Industrial collision (2300) vs ArmorType.of Industrial Armor (2425)', () => {
    // EquipmentType.get("IS Industrial") resolves to MiscType.createIndustrialStructure (2300)
    expect(javaArmorIntroduction(14, false, false, false)).toEqual({
      name: 'Industrial',
      year: 2300,
    });
    expect(javaArmorIntroduction(14, true, true, false)).toEqual({
      name: 'Industrial',
      year: 2300,
    });
    // ArmorType.of(14, ...) resolves to ArmorType.createIndustrialArmor (2430 approx -> 2425)
    expect(armorTypeIntroduction(14, false, false, false)).toEqual({
      name: 'Industrial',
      year: 2425,
    });
  });

  it('keeps Standard (0) absent in TestEntity but present in ArmorType.of (2455)', () => {
    expect(javaArmorIntroduction(0, false, false, false)).toBeUndefined();
    expect(javaArmorIntroduction(0, true, true, false)).toBeUndefined();
    expect(armorTypeIntroduction(0, false, false, false)).toEqual({
      name: 'Standard',
      year: 2455,
    });
  });

  it('models Patchwork (7) via javaPatchworkArmorIntroduction and ArmorType.of (1950)', () => {
    expect(javaArmorIntroduction(7, false, false, false)).toBeUndefined();
    expect(javaPatchworkArmorIntroduction(false, false)).toEqual({
      name: 'Patchwork',
      year: 1950,
    });
    expect(javaPatchworkArmorIntroduction(true, false)).toEqual({
      name: 'Patchwork',
      year: 1950,
    });
    expect(armorTypeIntroduction(7, false, false, false)).toEqual({
      name: 'Patchwork',
      year: 1950,
    });
  });
});

describe('Static tech levels and unsupported codes', () => {
  it.each([
    [0, false, RulesLevel.INTRODUCTORY],
    [1, false, RulesLevel.STANDARD],
    [2, false, RulesLevel.ADVANCED],
    [7, false, RulesLevel.ADVANCED],
    [9, false, RulesLevel.STANDARD], // ArmorType.java:533 uses TechAdvancement default STANDARD
    [18, true, RulesLevel.EXPERIMENTAL],
    [29, false, RulesLevel.EXPERIMENTAL],
    [39, false, RulesLevel.ADVANCED],
    [40, false, RulesLevel.STANDARD],
    [42, true, RulesLevel.STANDARD],
    [43, false, RulesLevel.STANDARD],
    [51, false, RulesLevel.STANDARD],
  ] as const)(
    'code=%i clanArmor=%s has staticTechLevel %s',
    (code, clanArmor, expectedLevel) => {
      expect(
        getJavaArmorTechProgression(code, clanArmor)?.staticTechLevel,
      ).toBe(expectedLevel);
    },
  );

  it('returns undefined for unsupported or non-integer armor codes', () => {
    for (const bad of [-1, -2, 52, 99, Number.NaN, 1.5]) {
      expect(getJavaArmorTechProgression(bad, false)).toBeUndefined();
      expect(javaArmorIntroduction(bad, false, false, false)).toBeUndefined();
      expect(armorTypeIntroduction(bad, false, false, false)).toBeUndefined();
    }
  });
});
