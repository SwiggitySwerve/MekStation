/**
 * MegaMek 48fcb2f64 BLKFile.java:484-532 reads the armor material and
 * protection independently. EquipmentType.java:128-136 defines BAR 2..10.
 */
import { readFileSync } from 'node:fs';

import { resolveBarMaterialRating } from '@/types/construction/SupportArmorCodes';
import { UnitContract } from '@/types/contracts';

const outrider = JSON.parse(
  readFileSync('public/data/units/vehicles/Outrider.json', 'utf8'),
);

const parseArmor = (armor: Record<string, unknown>) =>
  UnitContract.safeParse({ ...outrider, armor });

describe('uniform support armor material and protection', () => {
  it('preserves legacy armor without adding a second rating', () => {
    const armor = UnitContract.parse(outrider).armor!;
    expect(armor).toEqual(outrider.armor);
    expect(armor).not.toHaveProperty('barMaterialRating');
    expect(resolveBarMaterialRating(armor)).toBe(2);
  });

  it.each([undefined, 7])(
    'keeps BAR 2 material when protection is %s',
    (barRating) => {
      const armor = {
        type: 'BAR',
        byLocation: outrider.armor.byLocation,
        barMaterialRating: 2,
        ...(barRating === undefined ? {} : { barRating }),
      };
      const parsed = UnitContract.parse({ ...outrider, armor }).armor!;
      expect(parsed).toEqual(armor);
      expect(resolveBarMaterialRating(parsed)).toBe(2);
      expect(parsed.barRating).toBe(barRating);
    },
  );

  it('does not infer a material for absent inputs or invalid explicit values', () => {
    expect(resolveBarMaterialRating({ barRating: null })).toBeUndefined();
    expect(
      resolveBarMaterialRating({ barRating: 7, barMaterialRating: 11 }),
    ).toBeUndefined();
  });

  it.each([null, 0, 1, 3.2, 11, '2'])(
    'rejects an invalid material rating %p',
    (barMaterialRating) => {
      expect(parseArmor({ ...outrider.armor, barMaterialRating }).success).toBe(
        false,
      );
    },
  );

  it.each(['STANDARD', 'COMMERCIAL', 'PATCHWORK'])(
    'rejects BAR material on %s',
    (type) => {
      expect(
        parseArmor({ ...outrider.armor, type, barMaterialRating: 2 }).success,
      ).toBe(false);
    },
  );
});
