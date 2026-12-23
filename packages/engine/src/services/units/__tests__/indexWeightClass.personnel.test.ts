/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587.
 * EntityWeightClass.java:48-54,106,154-155,178-184,325-326,397-402.
 * BattleArmor.java:1200-1207, BLKBattleArmorFile.java:86-90.
 */
import { WeightClass } from '@/types/enums/WeightClass';

import { getSavedCustomUnitWeightClass } from '../customUnitMetadata';
import { mapRawIndexEntry, type RawUnitIndexEntry } from '../unitIndexMapper';

function indexed(unitType: string, tonnage: number, weightClass?: string) {
  const raw = {
    id: 'probe',
    path: 'probe.json',
    chassis: 'Probe',
    model: 'A',
    techBase: 'CLAN',
    unitType,
    tonnage,
    weightClass,
  } satisfies RawUnitIndexEntry;
  return mapRawIndexEntry(raw).weightClass;
}

it.each([
  ['BattleArmor', 4, 'PAL', WeightClass.ULTRALIGHT],
  ['Battle Armor', 4, 'LIGHT', WeightClass.LIGHT],
  ['BattleArmor', 4, 'MEDIUM', WeightClass.MEDIUM],
  ['BattleArmor', 4, 'HEAVY', WeightClass.HEAVY],
  ['BattleArmor', 4, 'ASSAULT', WeightClass.ASSAULT],
  ['Infantry', 0, undefined, WeightClass.LIGHT],
  ['Infantry', 80, 'ASSAULT', WeightClass.LIGHT],
  ['ProtoMek', 3, 'ASSAULT', WeightClass.LIGHT],
  ['ProtoMech', 5, 'LIGHT', WeightClass.MEDIUM],
  ['ProtoMech', 7, 'ULTRAHEAVY', WeightClass.HEAVY],
  ['ProtoMech', 9, 'HEAVY', WeightClass.ASSAULT],
  ['ProtoMech', 10, 'HEAVY', WeightClass.SUPERHEAVY],
  ['BattleMech', 50, 'ASSAULT', WeightClass.MEDIUM],
] as const)(
  '%s with tonnage %s and token %s uses %s for catalog and saved entries',
  (unitType, tonnage, weightClass, expected) => {
    expect(indexed(unitType, tonnage, weightClass)).toBe(expected);
    expect(
      getSavedCustomUnitWeightClass({ unitType, tonnage, weightClass }),
    ).toBe(expected);
  },
);

it('uses the reopened editor suit class ahead of a stale outer projection', () => {
  expect(
    getSavedCustomUnitWeightClass({
      unitType: 'BATTLEARMOR',
      tonnage: 6,
      weightClass: 'LIGHT',
      editorWeightClass: 'Assault',
    }),
  ).toBe(WeightClass.ASSAULT);
});

it('keeps sparse legacy rows accessible without changing unrelated family dispatch', () => {
  expect(indexed('BattleArmor', 6)).toBe(WeightClass.LIGHT);
  expect(
    getSavedCustomUnitWeightClass({ unitType: 'Battle Armor', tonnage: 6 }),
  ).toBe(WeightClass.ULTRALIGHT);
  expect(
    getSavedCustomUnitWeightClass({
      unitType: 'Vehicle',
      tonnage: 37,
      weightClass: 'ASSAULT',
    }),
  ).toBe(WeightClass.LIGHT);
  expect(() => indexed('MadeUpType', 4, 'PAL')).toThrow('unknown unitType');
});
