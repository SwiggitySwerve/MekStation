/**
 * Battle Armor Construction — Unit Tests
 *
 * Covers the weight-class limits and the armor, movement and squad checks.
 */

import { TechBase } from '@/types/enums/TechBase';
import {
  BAArmorType,
  BAWeightClass,
  BA_VALIDATION_RULES,
  BA_WEIGHT_CLASS_LIMITS,
  defaultSquadSize,
  BA_SQUAD_SIZE_MIN,
  BA_SQUAD_SIZE_MAX,
} from '@/types/unit/BattleArmorInterfaces';
import { validateArmor } from '@/utils/construction/battlearmor/armor';
import { validateTrooperMass } from '@/utils/construction/battlearmor/mass';
import {
  validateJumpMP,
  validateUmuMP,
  validateVtolClass,
} from '@/utils/construction/battlearmor/movement';
import { validateSquadSize } from '@/utils/construction/battlearmor/squad';

// ---------------------------------------------------------------------------
// 1. Trooper mass — weight class representative samples
// ---------------------------------------------------------------------------

describe('Trooper mass (BA_WEIGHT_CLASS_LIMITS)', () => {
  test('PA(L) max mass is 400 kg', () => {
    expect(BA_WEIGHT_CLASS_LIMITS[BAWeightClass.PA_L].maxMassKg).toBe(400);
  });

  test('Medium max mass is 1000 kg', () => {
    expect(BA_WEIGHT_CLASS_LIMITS[BAWeightClass.MEDIUM].maxMassKg).toBe(1000);
  });

  test('Assault max mass is 2000 kg', () => {
    expect(BA_WEIGHT_CLASS_LIMITS[BAWeightClass.ASSAULT].maxMassKg).toBe(2000);
  });

  test('VAL-BA-CLASS fires when trooper mass exceeds class cap', () => {
    const result = validateTrooperMass(2100, BAWeightClass.ASSAULT);
    expect(result.isValid).toBe(false);
    expect(
      result.errors.some((e) => e.includes(BA_VALIDATION_RULES.VAL_BA_CLASS)),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. Armor cap per weight class
// ---------------------------------------------------------------------------

describe('Armor cap (VAL-BA-ARMOR)', () => {
  // MegaMek 48fcb2f64: BattleArmor.java:1592-1600, TestBattleArmor.java:576-588
  const cases: [BAWeightClass, number][] = [
    [BAWeightClass.PA_L, 2],
    [BAWeightClass.LIGHT, 6],
    [BAWeightClass.MEDIUM, 10],
    [BAWeightClass.HEAVY, 14],
    [BAWeightClass.ASSAULT, 18],
  ];

  test.each(cases)('%s max armor points is %i', (wc, cap) => {
    expect(BA_WEIGHT_CLASS_LIMITS[wc].maxArmorPoints).toBe(cap);
  });

  test.each(cases)('validateArmor passes at %s cap (%i)', (wc, cap) => {
    const result = validateArmor(cap, BAArmorType.STANDARD, wc);
    expect(result.isValid).toBe(true);
  });

  test.each(cases)(
    'validateArmor fails one point above %s cap (%i)',
    (wc, cap) => {
      const result = validateArmor(cap + 1, BAArmorType.STANDARD, wc);
      expect(result.isValid).toBe(false);
      expect(result.errors[0]).toMatch(/VAL-BA-ARMOR/);
    },
  );

  test('Mimetic armor forbidden on Heavy', () => {
    const result = validateArmor(5, BAArmorType.MIMETIC, BAWeightClass.HEAVY);
    expect(result.isValid).toBe(false);
    expect(result.errors.some((e) => e.includes('VAL-BA-ARMOR'))).toBe(true);
  });

  test('Mimetic armor forbidden on Assault', () => {
    const result = validateArmor(5, BAArmorType.MIMETIC, BAWeightClass.ASSAULT);
    expect(result.isValid).toBe(false);
  });

  test('Mimetic armor allowed on Light', () => {
    const result = validateArmor(3, BAArmorType.MIMETIC, BAWeightClass.LIGHT);
    expect(result.isValid).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. Movement MP caps
// ---------------------------------------------------------------------------

describe('Movement MP caps (VAL-BA-MP)', () => {
  test.each([
    [BAWeightClass.PA_L, 3],
    [BAWeightClass.LIGHT, 3],
    [BAWeightClass.MEDIUM, 2],
    [BAWeightClass.HEAVY, 2],
    [BAWeightClass.ASSAULT, 1],
  ] as [BAWeightClass, number][])('%s max ground MP is %i', (wc, cap) => {
    expect(BA_WEIGHT_CLASS_LIMITS[wc].maxGroundMP).toBe(cap);
  });

  test.each([
    [BAWeightClass.PA_L, 3],
    [BAWeightClass.LIGHT, 3],
    [BAWeightClass.MEDIUM, 3],
    [BAWeightClass.HEAVY, 2],
    [BAWeightClass.ASSAULT, 0],
  ] as [BAWeightClass, number][])('%s max jump MP is %i', (wc, cap) => {
    expect(BA_WEIGHT_CLASS_LIMITS[wc].maxJumpMP).toBe(cap);
  });

  test('Assault cannot jump — VAL-BA-MP fires', () => {
    const result = validateJumpMP(1, BAWeightClass.ASSAULT);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]).toMatch(/VAL-BA-MP/);
  });

  // MegaMek 48fcb2f64 TestBattleArmor.java:366-372: no VTOL above Medium.
  test('VTOL rejected on Heavy — VAL-BA-MP fires', () => {
    const result = validateVtolClass(BAWeightClass.HEAVY);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]).toMatch(/VAL-BA-MP/);
  });

  test('VTOL allowed on PA(L)', () => {
    const result = validateVtolClass(BAWeightClass.PA_L);
    expect(result.isValid).toBe(true);
  });

  test('VTOL allowed on Light', () => {
    const result = validateVtolClass(BAWeightClass.LIGHT);
    expect(result.isValid).toBe(true);
  });

  test('UMU max 3 on any class; 4 fires VAL-BA-MP', () => {
    const result = validateUmuMP(4, BAWeightClass.MEDIUM);
    expect(result.isValid).toBe(false);
    expect(result.errors.some((e) => e.includes('VAL-BA-MP'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 4. Squad composition
// ---------------------------------------------------------------------------

describe('Squad composition (VAL-BA-SQUAD)', () => {
  test('IS default squad size is 4', () => {
    expect(defaultSquadSize(TechBase.INNER_SPHERE)).toBe(4);
  });

  test('Clan default squad size is 5', () => {
    expect(defaultSquadSize(TechBase.CLAN)).toBe(5);
  });

  test('Squad sizes 1-6 are legal', () => {
    expect(BA_SQUAD_SIZE_MIN).toBe(1);
    expect(BA_SQUAD_SIZE_MAX).toBe(6);
  });

  test('Squad size 0 is a hard error', () => {
    const result = validateSquadSize(0, TechBase.INNER_SPHERE);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]).toMatch(/VAL-BA-SQUAD/);
  });

  test('Squad size 7 is a hard error', () => {
    const result = validateSquadSize(7, TechBase.INNER_SPHERE);
    expect(result.isValid).toBe(false);
  });

  test('IS squad of 3 is a warning, not an error', () => {
    const result = validateSquadSize(3, TechBase.INNER_SPHERE);
    expect(result.isValid).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toMatch(/VAL-BA-SQUAD/);
  });

  test('Clan squad of 4 is a warning, not an error', () => {
    const result = validateSquadSize(4, TechBase.CLAN);
    expect(result.isValid).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  test('IS squad of 4 is clean (no errors, no warnings)', () => {
    const result = validateSquadSize(4, TechBase.INNER_SPHERE);
    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });
});
