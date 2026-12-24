/**
 * Support vehicle limits from MegaMek's TestSupportVehicle: the hydrofoil
 * chassis mod stops at 100 tons (:1318-1322) and armor takes item slots
 * (:1585-1601, ArmorType.java:283-293).
 */

import { importBLKDefinition } from '@/services/units/importBLKDefinition';

const blk = (tags: Record<string, string>): string =>
  Object.entries({
    Name: 'Probe',
    Model: 'A',
    year: '3075',
    type: 'IS Level 3',
    cruiseMP: '3',
    engine_type: '1',
    structural_tech_rating: '4',
    engine_tech_rating: '4',
    ...tags,
  })
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>\n`)
    .join('');

async function errorsMatching(
  text: string,
  pattern: RegExp,
): Promise<readonly string[]> {
  const imported = await importBLKDefinition(text);
  if (!imported.success) throw new Error(imported.error.message);
  const errors = imported.data.definition.validationErrors as string[];
  return errors.filter((error) => pattern.test(error));
}

const boat = (tonnage: string): string =>
  blk({
    UnitType: tonnage === '100' ? 'SupportTank' : 'LargeSupportTank',
    motion_type: 'Hydrofoil',
    tonnage,
    armor_type: '49',
    barrating: '8',
    armor: '5\n5\n5\n5',
    'Body Equipment': 'HydroFoilChassisMod',
  });

/** Four one-slot weapons on a 5-ton truck, which has five item slots. */
const truck = (armorType: string, armorRating: string): string =>
  blk({
    UnitType: 'SupportTank',
    motion_type: 'Wheeled',
    tonnage: '5',
    armor_type: armorType,
    armor_tech_rating: armorRating,
    armor: '2\n2\n2\n2',
    'Front Equipment': 'Machine Gun\nMachine Gun\nMachine Gun\nMachine Gun',
  });

describe('support vehicle hydrofoil limit', () => {
  it('refuses the hydrofoil chassis mod above 100 tons only', async () => {
    await expect(errorsMatching(boat('150'), /Hydrofoil/)).resolves.toEqual([
      'The Hydrofoil Chassis Mod may not be used on naval support vehicles larger than 100 tons.',
    ]);
    await expect(errorsMatching(boat('100'), /Hydrofoil/)).resolves.toEqual([]);
  });
});

describe('support vehicle armor item slots', () => {
  const slots = /item slots/;

  it('counts none for standard armor or BAR 10 below rating E', async () => {
    await expect(errorsMatching(truck('0', '3'), slots)).resolves.toEqual([]);
    await expect(errorsMatching(truck('51', '3'), slots)).resolves.toEqual([]);
  });

  it.each([
    ['IS ferro-fibrous', '1', '3', 1],
    ['BAR 10 at rating E', '51', '4', 1],
    ['heavy ferro-fibrous', '6', '3', 2],
  ])('counts the slots of %s', async (_name, armorType, rating, over) => {
    await expect(
      errorsMatching(truck(armorType, rating), slots),
    ).resolves.toEqual([
      `Not enough item slots available! Using ${over} slot(s) too many.`,
    ]);
  });
});
