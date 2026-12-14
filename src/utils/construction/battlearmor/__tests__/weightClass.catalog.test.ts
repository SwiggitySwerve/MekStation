/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * EntityWeightClass.java:48-52 and BattleArmor.java:1200-1207.
 */
import { WeightClass } from '@/types/enums/WeightClass';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

import {
  getBattleArmorUnitWeightClass,
  parseBattleArmorCatalogWeightClass,
  toBattleArmorCatalogWeightClassToken,
} from '../weightClass';

describe('Battle Armor class identity', () => {
  it.each([
    ['PAL', BattleArmorWeightClass.PA_L, WeightClass.ULTRALIGHT],
    ['LIGHT', BattleArmorWeightClass.LIGHT, WeightClass.LIGHT],
    ['MEDIUM', BattleArmorWeightClass.MEDIUM, WeightClass.MEDIUM],
    ['HEAVY', BattleArmorWeightClass.HEAVY, WeightClass.HEAVY],
    ['ASSAULT', BattleArmorWeightClass.ASSAULT, WeightClass.ASSAULT],
  ] as const)(
    'keeps %s from contract through editor and index',
    (token, label, expected) => {
      expect(parseBattleArmorCatalogWeightClass(token)).toBe(label);
      expect(toBattleArmorCatalogWeightClassToken(label)).toBe(token);
      expect(getBattleArmorUnitWeightClass(label)).toBe(expected);
      expect(getBattleArmorUnitWeightClass(token)).toBe(expected);
    },
  );

  it('reads the older editor key without serializing it into new contracts', () => {
    const legacy = parseBattleArmorCatalogWeightClass('PA_L');
    expect(legacy).toBe(BattleArmorWeightClass.PA_L);
    expect(toBattleArmorCatalogWeightClassToken(legacy!)).toBe('PAL');
    expect(parseBattleArmorCatalogWeightClass('PA(L)')).toBeUndefined();
  });
  it.each([
    undefined,
    null,
    1,
    0,
    5,
    '5',
    'light',
    'ASSAULT ',
    '__proto__',
    'constructor',
    {},
    ['HEAVY'],
  ])('does not infer a class from %p', (value) => {
    expect(getBattleArmorUnitWeightClass(value)).toBeUndefined();
    expect(parseBattleArmorCatalogWeightClass(value)).toBeUndefined();
  });
});
