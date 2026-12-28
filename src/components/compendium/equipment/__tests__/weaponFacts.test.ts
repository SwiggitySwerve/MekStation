/**
 * @jest-environment node
 */
import { EquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';

import type { WeaponFactsSource } from '../weaponFacts';

import { weaponDamage, weaponRanges } from '../weaponFacts';

const service = new EquipmentLookupService();
let items: readonly IEquipmentItem[];

beforeAll(async () => {
  await service.initialize();
  items = service.getAllEquipment();
});

const weapon = (id: string): WeaponFactsSource => {
  const found = items.find((item) => item.id === id);
  if (!found) throw new Error(`No catalog weapon "${id}"`);
  return found;
};

describe('weapon facts from the shipped catalog', () => {
  it.each([
    ['medium-laser', '5', '5'],
    ['srm-6', '2/missile', '2 per missile, 12 if all 6 hit'],
    ['lrm-20', '1/missile', '1 per missile, 20 if all 20 hit'],
    // The battle fires 1-point long-range or 2-point short-range missiles.
    [
      'mml-3',
      '1–2/missile',
      '1 per long-range missile, 2 per short-range missile',
    ],
    // The battle's damage by range (rangeDamage.ts).
    ['heavy-gauss-rifle', '25/20/10', '25 short, 20 medium, 10 long'],
    ['snub-nose-ppc', '10/8/5', '10 short, 8 medium, 5 long'],
    ['thunderbolt-5', '5', '5, or 2 within 5 hexes'],
    [
      'extended-lrm-10',
      '1/missile',
      '1 per missile, 10 if all 10 hit, or 5 within 10 hexes',
    ],
    ['hatchet', '4–20', "4 to 20, by the tonnage of the 'Mech"],
    ['ams', '0', '0'],
  ])('reads the damage of %s', (id, short, full) => {
    expect(weaponDamage(weapon(id))).toEqual({ short, full });
  });

  it('gives every weapon a damage without a code word', () => {
    const weapons = items.filter(
      ({ category }) =>
        category !== EquipmentCategory.AMMUNITION &&
        category !== EquipmentCategory.ELECTRONICS &&
        category !== EquipmentCategory.MISC_EQUIPMENT,
    );
    expect(weapons.length).toBeGreaterThan(500);
    for (const item of weapons) {
      const damage = weaponDamage(item);
      // The Claw is listed as equipment and has no damage of its own.
      if (item.id === 'claw') continue;
      expect(`${item.id} ${damage?.short}`).toMatch(
        / (\d[\d.,]*(\/missile|(\/\d+){2}|–\d+(\/missile)?)?|Special)$/,
      );
      expect(damage?.full).not.toMatch(/java|variable|undefined|NaN/i);
    }
  });

  it('reads the ranges, and leaves out the ones a weapon does not have', () => {
    expect(weaponRanges(weapon('lrm-20'))).toEqual([
      { label: 'Minimum', distance: '6 hexes' },
      { label: 'Short', distance: '7 hexes' },
      { label: 'Medium', distance: '14 hexes' },
      { label: 'Long', distance: '21 hexes' },
    ]);
    expect(weaponRanges(weapon('medium-laser')).map((r) => r.distance)).toEqual(
      ['3 hexes', '6 hexes', '9 hexes'],
    );
    expect(weaponRanges(weapon('hatchet'))).toEqual([]);
  });
});
