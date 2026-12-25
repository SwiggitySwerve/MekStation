/**
 * Focused tests for Battle Armor weight class owner (`weightClass.ts`)
 * and shared `<Turret>` decode owner (`sourceHeader.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:48-52,77`
 * - `megamek/src/megamek/common/loaders/BLKBattleArmorFile.java:86-90,146-156`
 */

import { formatBAWeightClass } from '@/services/conversion/BlkExportServiceCore.formatters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { BattleArmorUnitHandler } from '@/services/units/handlers/BattleArmorUnitHandler';
import {
  BAArmorType,
  BAWeightClass,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

import { validateArmor } from '../armor';
import { validateBattleArmorSourceCriticals } from '../sourceCritical';
import {
  parseBattleArmorBlkHeader,
  parseBattleArmorBlkTurret,
  type BattleArmorBlkSource,
} from '../sourceHeader';
import { deriveBattleArmorSourceMass } from '../sourceMassAdapter';
import { validateBattleArmorSource } from '../validation';
import {
  BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE,
  BATTLE_ARMOR_WEIGHT_CLASS_MAX_CODE,
  BATTLE_ARMOR_WEIGHT_CLASS_MIN_CODE,
  BATTLE_ARMOR_WEIGHT_CLASS_TABLE,
  battleArmorCodeToBAWeightClass,
  battleArmorCodeToPersonnelWeightClass,
  battleArmorWeightClassToCode,
  getBattleArmorMaxArmorPoints,
  isBattleArmorWeightClassCode,
  toBAWeightClass,
  toPersonnelBattleArmorWeightClass,
  type BattleArmorWeightClassCode,
} from '../weightClass';

const blkParser = new BlkParserService();
const baHandler = new BattleArmorUnitHandler();

function parseQuadBlkWithTurret(turretTag?: string): BattleArmorBlkSource {
  const blk = [
    '<UnitType>',
    'BattleArmor',
    '</UnitType>',
    '<Name>',
    'Fenrir Battle Armor',
    '</Name>',
    '<Model>',
    '[SRM]',
    '</Model>',
    '<year>',
    '3060',
    '</year>',
    '<type>',
    'IS Level 2',
    '</type>',
    '<Trooper Count>',
    '4',
    '</Trooper Count>',
    '<weightclass>',
    '4',
    '</weightclass>',
    '<chassis>',
    'quad',
    '</chassis>',
    '<motion_type>',
    'Leg',
    '</motion_type>',
    '<cruiseMP>',
    '4',
    '</cruiseMP>',
    '<armor>',
    '14',
    '</armor>',
    ...(turretTag === undefined ? [] : ['<Turret>', turretTag, '</Turret>']),
    '<Squad Equipment>',
    '</Squad Equipment>',
  ].join('\n');
  const parsed = blkParser.parse(blk);
  expect(parsed.success).toBe(true);
  return parsed.data!.document;
}

describe('Battle Armor weightClass single owner', () => {
  const cases: readonly [
    BattleArmorWeightClassCode,
    BAWeightClass,
    BattleArmorWeightClass,
    string,
  ][] = [
    [0, BAWeightClass.PA_L, BattleArmorWeightClass.PA_L, '0'],
    [1, BAWeightClass.LIGHT, BattleArmorWeightClass.LIGHT, '1'],
    [2, BAWeightClass.MEDIUM, BattleArmorWeightClass.MEDIUM, '2'],
    [3, BAWeightClass.HEAVY, BattleArmorWeightClass.HEAVY, '3'],
    [4, BAWeightClass.ASSAULT, BattleArmorWeightClass.ASSAULT, '4'],
  ];

  it('defines canonical 0..4 bounds and 5 table entries', () => {
    expect(BATTLE_ARMOR_WEIGHT_CLASS_MIN_CODE).toBe(0);
    expect(BATTLE_ARMOR_WEIGHT_CLASS_MAX_CODE).toBe(4);
    expect(BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE).toBe(2);
    expect(BATTLE_ARMOR_WEIGHT_CLASS_TABLE).toHaveLength(5);
  });

  it.each(cases)(
    'round-trips code %i <-> %s <-> %s across enum facades, handler, and BLK formatter',
    (code, baEnum, personnelEnum, formattedCode) => {
      expect(isBattleArmorWeightClassCode(code)).toBe(true);
      expect(battleArmorCodeToBAWeightClass(code)).toBe(baEnum);
      expect(battleArmorCodeToPersonnelWeightClass(code)).toBe(personnelEnum);
      expect(battleArmorWeightClassToCode(baEnum)).toBe(code);
      expect(battleArmorWeightClassToCode(personnelEnum)).toBe(code);
      expect(toBAWeightClass(personnelEnum)).toBe(baEnum);
      expect(toPersonnelBattleArmorWeightClass(baEnum)).toBe(personnelEnum);
      expect(formatBAWeightClass(personnelEnum)).toBe(formattedCode);
      expect(formatBAWeightClass(baEnum)).toBe(formattedCode);

      const blk = [
        '<UnitType>',
        'BattleArmor',
        '</UnitType>',
        '<Name>',
        `Suit ${code}`,
        '</Name>',
        '<year>',
        '3060',
        '</year>',
        '<type>',
        'IS Level 2',
        '</type>',
        '<Trooper Count>',
        '4',
        '</Trooper Count>',
        '<weightclass>',
        String(code),
        '</weightclass>',
        '<chassis>',
        'biped',
        '</chassis>',
        '<motion_type>',
        'Leg',
        '</motion_type>',
        '<cruiseMP>',
        '1',
        '</cruiseMP>',
        '<armor>',
        '2',
        '</armor>',
      ].join('\n');
      const parsed = blkParser.parse(blk);
      expect(parsed.success).toBe(true);
      const handled = baHandler.parse(parsed.data!.document);
      expect(handled.success).toBe(true);
      expect(handled.data?.unit.baWeightClass).toBe(personnelEnum);
    },
  );

  it('returns undefined for out-of-range codes and unknown or prototype-key labels', () => {
    for (const invalidCode of [-1, 5, 1.5, Number.NaN, 99]) {
      expect(isBattleArmorWeightClassCode(invalidCode)).toBe(false);
      expect(battleArmorCodeToBAWeightClass(invalidCode)).toBeUndefined();
      expect(
        battleArmorCodeToPersonnelWeightClass(invalidCode),
      ).toBeUndefined();
    }
    for (const unknownLabel of [
      '',
      'UNKNOWN',
      'PAL',
      'light',
      'toString',
      'constructor',
      '__proto__',
    ]) {
      expect(battleArmorWeightClassToCode(unknownLabel)).toBeUndefined();
      expect(toBAWeightClass(unknownLabel)).toBeUndefined();
      expect(toPersonnelBattleArmorWeightClass(unknownLabel)).toBeUndefined();
      expect(formatBAWeightClass(unknownLabel as BattleArmorWeightClass)).toBe(
        '2',
      );
    }
  });
});

describe('Shared Battle Armor <Turret> header decode', () => {
  it.each([
    [undefined, 0, false, 0, 11],
    ['', 0, false, 0, 11],
    ['Standard', 0, false, 0, 11],
    ['Standard:0', 0, false, 0, 11],
    ['Standard:-1', -1, false, 0, 11],
    ['Standard:3', 3, false, 0.06, 10],
    ['Modular:3', 3, true, 0.08, 9],
    ['MODULAR:4', 4, true, 0.09, 9],
    ['Configurable:2', 2, true, 0.07, 9],
    ['configurable: 5', 5, true, 0.1, 9],
  ] as const)(
    'decodes <Turret> %j identically across header, mass, and critical-slot consumers',
    (
      rawTurret,
      expectedCapacity,
      expectedModular,
      expectedMiscWeight,
      expectedQuadAssaultBodySlots,
    ) => {
      const doc = parseQuadBlkWithTurret(rawTurret);
      const turret = parseBattleArmorBlkTurret(doc.rawTags);
      expect(turret).toEqual({
        turretCapacity: expectedCapacity,
        modularTurret: expectedModular,
      });

      const headerRes = parseBattleArmorBlkHeader(doc);
      expect(headerRes.ok).toBe(true);
      if (!headerRes.ok) return;
      expect(headerRes.header.turretCapacity).toBe(expectedCapacity);
      expect(headerRes.header.modularTurret).toBe(expectedModular);
      expect(headerRes.header.turretGap).toBeUndefined();
      expect(headerRes.header.miscTurretWeight).toBeCloseTo(
        expectedMiscWeight,
        10,
      );

      const mass = deriveBattleArmorSourceMass(doc);
      expect(mass.terms['trooper.0.getWeightMisc']).toBeCloseTo(
        expectedMiscWeight,
        10,
      );

      const crits = validateBattleArmorSourceCriticals(doc);
      expect(crits.capacities?.TU).toBe(expectedCapacity);
      expect(crits.capacities?.BODY).toBe(expectedQuadAssaultBodySlots);
      expect(crits.gaps).toEqual([]);
    },
  );

  it('surfaces the same turret gap in both mass and critical-slot consumers on non-integer turret size', () => {
    const doc = parseQuadBlkWithTurret('Modular:abc');
    const turret = parseBattleArmorBlkTurret(doc.rawTags);
    expect(turret.turretCapacity).toBeUndefined();
    expect(turret.modularTurret).toBe(false);
    expect(turret.gap).toMatch(/Invalid BattleArmor Turret size "Modular:abc"/);

    const mass = deriveBattleArmorSourceMass(doc);
    expect(mass.termGaps['trooper.0.getWeightMisc']).toBe(turret.gap);

    const crits = validateBattleArmorSourceCriticals(doc);
    expect(crits.capacities?.TU).toBeUndefined();
    expect(crits.gaps).toContain(turret.gap);
  });
});

describe('Battle Armor editor-vs-source armor cap parity (BattleArmor.java:1592-1600, TestBattleArmor.java:576)', () => {
  const capCases: readonly [
    BattleArmorWeightClassCode,
    BAWeightClass,
    BattleArmorWeightClass,
    number,
  ][] = [
    [0, BAWeightClass.PA_L, BattleArmorWeightClass.PA_L, 2],
    [1, BAWeightClass.LIGHT, BattleArmorWeightClass.LIGHT, 6],
    [2, BAWeightClass.MEDIUM, BattleArmorWeightClass.MEDIUM, 10],
    [3, BAWeightClass.HEAVY, BattleArmorWeightClass.HEAVY, 14],
    [4, BAWeightClass.ASSAULT, BattleArmorWeightClass.ASSAULT, 18],
  ];

  function parseUnitWithArmor(
    code: BattleArmorWeightClassCode,
    armorPoints: number,
  ) {
    const blk = [
      '<UnitType>',
      'BattleArmor',
      '</UnitType>',
      '<Name>',
      `Cap Test ${code}`,
      '</Name>',
      '<year>',
      '3060',
      '</year>',
      '<type>',
      'IS Level 2',
      '</type>',
      '<Trooper Count>',
      '4',
      '</Trooper Count>',
      '<weightclass>',
      String(code),
      '</weightclass>',
      '<chassis>',
      'biped',
      '</chassis>',
      '<motion_type>',
      'Leg',
      '</motion_type>',
      '<cruiseMP>',
      '1',
      '</cruiseMP>',
      '<armor>',
      String(armorPoints),
      '</armor>',
    ].join('\n');
    const parsed = blkParser.parse(blk);
    expect(parsed.success).toBe(true);
    const handled = baHandler.parse(parsed.data!.document);
    expect(handled.success).toBe(true);
    return handled.data!.unit;
  }

  it.each(capCases)(
    'aligns BA_WEIGHT_CLASS_LIMITS, validateArmor, and validateBattleArmorSource at code %i (%s / %s) cap=%i',
    (code, baEnum, personnelEnum, expectedCap) => {
      expect(BA_WEIGHT_CLASS_LIMITS[baEnum].maxArmorPoints).toBe(expectedCap);
      expect(getBattleArmorMaxArmorPoints(baEnum)).toBe(expectedCap);
      expect(getBattleArmorMaxArmorPoints(personnelEnum)).toBe(expectedCap);

      // Editor validator passes at exact cap and fails at cap + 1
      expect(
        validateArmor(expectedCap, BAArmorType.STANDARD, baEnum).isValid,
      ).toBe(true);
      const editorOver = validateArmor(
        expectedCap + 1,
        BAArmorType.STANDARD,
        baEnum,
      );
      expect(editorOver.isValid).toBe(false);
      expect(editorOver.errors[0]).toContain(
        `cap is ${expectedCap} armor points`,
      );
      expect(editorOver.errors[0]).toContain('VAL-BA-ARMOR');

      // Source validator on real parsed BLK passes at exact cap and fails at cap + 1
      const atCapUnit = parseUnitWithArmor(code, expectedCap);
      expect(atCapUnit.baWeightClass).toBe(personnelEnum);
      expect(validateBattleArmorSource(atCapUnit)).toEqual([]);

      const overCapUnit = parseUnitWithArmor(code, expectedCap + 1);
      expect(validateBattleArmorSource(overCapUnit)).toContain(
        `Armor per trooper (${expectedCap + 1}) exceeds maximum (${expectedCap}) for ${personnelEnum}`,
      );
    },
  );

  it('preserves unknown weightClass behavior in validateBattleArmorSource without throwing', () => {
    expect(getBattleArmorMaxArmorPoints('UNKNOWN')).toBeUndefined();
    const unit = parseUnitWithArmor(2, 10);
    const unknownClassUnit = {
      ...unit,
      baWeightClass: 'UNKNOWN' as BattleArmorWeightClass,
    };
    expect(validateBattleArmorSource(unknownClassUnit)).toEqual([]);
  });
});
