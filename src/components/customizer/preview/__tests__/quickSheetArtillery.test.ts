/**
 * The quick sheet says a piece's catalog range in map sheets, not hexes
 * (ISArrowIV.java:56-59, CLArrowIV.java:60-63).
 */
import type { IRecordSheetEquipment } from '@/types/printing';

import { quickSheetItemDetail } from '../quickSheetFacts';

const weapon = (name: string, long: number): IRecordSheetEquipment => ({
  id: name,
  name,
  location: 'Right Torso',
  locationAbbr: 'RT',
  heat: 10,
  damage: 20,
  minimum: 0,
  short: 1,
  medium: 2,
  long,
  quantity: 1,
  isWeapon: true,
  isAmmo: false,
});

it.each([
  ['Arrow IV', 8],
  ['Arrow IV (Clan)', 9],
])('says the range of %s in map sheets', (name, sheets) => {
  expect(quickSheetItemDetail(weapon(name, sheets))).toBe(
    `Damage 20 · Range ${sheets} map sheets · Heat 10`,
  );
});

it('keeps the hex ranges of an artillery cannon', () => {
  expect(quickSheetItemDetail(weapon('Sniper Cannon', 12))).toContain(
    'Range 1/2/12',
  );
});
