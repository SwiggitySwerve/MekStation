/**
 * MegaMek reads only the equipment blocks it names (BLKTankFile.java) and
 * passes over any other one; the import must say what it left out.
 */

import { importBLKDefinition } from '@/services/units/importBLKDefinition';

const vehicle = (unitType: string, extra: string): string =>
  Object.entries({
    UnitType: unitType,
    Name: 'Probe',
    Model: 'A',
    year: '3075',
    type: 'IS Level 2',
    motion_type: unitType === 'VTOL' ? 'VTOL' : 'Tracked',
    Tonnage: '20',
    cruiseMP: '4',
    engine_type: '0',
    armor_type: '0',
    armor: unitType === 'VTOL' ? '10\n8\n8\n6\n2' : '10\n8\n8\n6',
    'Front Equipment': 'Medium Laser',
    slotless_equipment: 'CLCASE',
    'Sponson Turret Equipment': '',
  })
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>\n`)
    .join('') + extra;

async function warnings(text: string): Promise<readonly string[]> {
  const imported = await importBLKDefinition(text);
  if (!imported.success) throw new Error(imported.error.message);
  return imported.data.warnings.filter((warning) => /block/i.test(warning));
}

describe('BLK vehicle equipment block MekStation does not read', () => {
  it.each(['Tank', 'VTOL', 'SupportTank'])(
    'names the block and its items for a %s',
    async (unitType) => {
      await expect(
        warnings(
          vehicle(
            unitType,
            '<Frnt Equipment>\nSmall Laser\nMachine Gun\n</Frnt Equipment>\n',
          ),
        ),
      ).resolves.toEqual([
        'Ignored unknown equipment block <Frnt Equipment>: Small Laser, Machine Gun',
      ]);
    },
  );

  it('stays silent for known blocks and for an empty unknown block', async () => {
    await expect(
      warnings(vehicle('Tank', '<Frnt Equipment>\n</Frnt Equipment>\n')),
    ).resolves.toEqual([]);
  });
});
