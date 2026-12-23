/**
 * Aerospace & Capital Weight Class — Unit & Catalog Parity Tests
 *
 * Pinned truth: `megamek@48fcb2f64:megamek/src/megamek/common/units/EntityWeightClass.java`
 * - `:76,92-93,302-309` FixedWingSupport: <5 SMALL_SUPPORT, <=100 MEDIUM_SUPPORT, >100 LARGE_SUPPORT
 * - `:100,312-318` AeroSpaceFighter & ConvFighter: <=45 LIGHT, <=70 MEDIUM, >70 HEAVY (no Assault)
 * - `:310-311` SmallCraft: always SMALL_CRAFT
 * - `:101-102,295-301` DropShip: <=2499 SMALL_DROPSHIP, <=9999 MEDIUM_DROPSHIP, >9999 LARGE_DROPSHIP
 * - `:103-104,288-294` JumpShip/WarShip/SpaceStation: <=749999 SMALL_CAPITAL, >749999 LARGE_CAPITAL
 *
 * Checks `getAerospaceWeightClass` against all 620 committed aerospace catalog files.
 */

import fs from 'node:fs';
import path from 'node:path';

import { WeightClass } from '@/types/enums/WeightClass';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  getAerospaceWeightClass,
  toAerospaceCatalogWeightClassToken,
} from '../weightClass';

describe('getAerospaceWeightClass (pinned MegaMek 48fcb2f64)', () => {
  it.each<[number, WeightClass]>([
    [5, WeightClass.LIGHT],
    [45, WeightClass.LIGHT],
    [45.5, WeightClass.MEDIUM],
    [46, WeightClass.MEDIUM],
    [50, WeightClass.MEDIUM],
    [70, WeightClass.MEDIUM],
    [70.5, WeightClass.HEAVY],
    [71, WeightClass.HEAVY],
    [100, WeightClass.HEAVY],
    [105, WeightClass.HEAVY],
  ])('classifies %s t ASF and ConvFighter as %s', (tonnage, expected) => {
    expect(getAerospaceWeightClass(tonnage)).toBe(expected);
    expect(
      getAerospaceWeightClass(tonnage, {
        unitType: UnitType.AEROSPACE,
        subType: AerospaceSubType.AEROSPACE_FIGHTER,
      }),
    ).toBe(expected);
    expect(
      getAerospaceWeightClass(tonnage, {
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
      }),
    ).toBe(expected);
  });

  it.each<[number, WeightClass]>([
    [4.999, WeightClass.SMALL_SUPPORT],
    [5, WeightClass.MEDIUM_SUPPORT],
    [50, WeightClass.MEDIUM_SUPPORT],
    [100, WeightClass.MEDIUM_SUPPORT],
    [100.5, WeightClass.LARGE_SUPPORT],
    [200, WeightClass.LARGE_SUPPORT],
  ])('classifies %s t FixedWingSupport as %s', (tonnage, expected) => {
    expect(
      getAerospaceWeightClass(tonnage, {
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
        isFixedWingSupport: true,
      }),
    ).toBe(expected);
    expect(
      getAerospaceWeightClass(tonnage, { subType: 'FixedWingSupport' }),
    ).toBe(expected);
  });

  it.each([5, 25, 100, 150, 200])(
    'classifies %s t Small Craft as Small Craft',
    (tonnage) => {
      expect(
        getAerospaceWeightClass(tonnage, {
          unitType: UnitType.SMALL_CRAFT,
          subType: AerospaceSubType.SMALL_CRAFT,
        }),
      ).toBe(WeightClass.SMALL_CRAFT);
    },
  );

  it.each<[number, WeightClass]>([
    [400, WeightClass.SMALL_DROPSHIP],
    [2499, WeightClass.SMALL_DROPSHIP],
    [2500, WeightClass.MEDIUM_DROPSHIP],
    [9999, WeightClass.MEDIUM_DROPSHIP],
    [10000, WeightClass.LARGE_DROPSHIP],
    [100000, WeightClass.LARGE_DROPSHIP],
  ])('classifies %s t DropShip as %s', (tonnage, expected) => {
    expect(
      getAerospaceWeightClass(tonnage, { unitType: UnitType.DROPSHIP }),
    ).toBe(expected);
  });

  it.each<[UnitType, number, WeightClass]>([
    [UnitType.JUMPSHIP, 100000, WeightClass.SMALL_CAPITAL],
    [UnitType.JUMPSHIP, 749999, WeightClass.SMALL_CAPITAL],
    [UnitType.JUMPSHIP, 750000, WeightClass.LARGE_CAPITAL],
    [UnitType.WARSHIP, 749999, WeightClass.SMALL_CAPITAL],
    [UnitType.WARSHIP, 750000, WeightClass.LARGE_CAPITAL],
    [UnitType.SPACE_STATION, 749999, WeightClass.SMALL_CAPITAL],
    [UnitType.SPACE_STATION, 750000, WeightClass.LARGE_CAPITAL],
  ])('classifies %s at %s t as %s', (unitType, tonnage, expected) => {
    expect(getAerospaceWeightClass(tonnage, { unitType })).toBe(expected);
  });
});

describe('aerospace weightClass of the committed catalog', () => {
  it('matches the committed weightClass of all 620 aerospace units', () => {
    const dir = path.resolve(process.cwd(), 'public/data/units/aerospace');
    const index = JSON.parse(
      fs.readFileSync(path.join(dir, 'index.json'), 'utf8'),
    ) as { units: { id: string; path: string }[] };
    expect(index.units).toHaveLength(620);

    const rows = index.units.map((entry) => {
      const unit = JSON.parse(
        fs.readFileSync(path.join(dir, entry.path), 'utf8'),
      ) as {
        id: string;
        unitType: string;
        subType: string;
        tonnage: number;
        weightClass: string;
      };
      return {
        id: unit.id,
        unitType: unit.unitType,
        subType: unit.subType,
        tonnage: unit.tonnage,
        catalogWeightClass: unit.weightClass,
      };
    });

    const catalogVsOwner: unknown[] = [];
    rows.forEach((row) => {
      const tsToken = toAerospaceCatalogWeightClassToken(
        getAerospaceWeightClass(row.tonnage, {
          unitType: row.unitType,
          subType: row.subType,
          isFixedWingSupport: row.subType === 'FixedWingSupport',
        }),
      );
      if (row.catalogWeightClass !== tsToken) {
        catalogVsOwner.push({
          id: row.id,
          catalog: row.catalogWeightClass,
          expected: tsToken,
        });
      }
    });

    expect(catalogVsOwner).toEqual([]);
  });
});
