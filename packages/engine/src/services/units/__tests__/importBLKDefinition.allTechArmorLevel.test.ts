/**
 * MegaMek takes any armor_tech_level integer (BLKFile.java:1950-1958) and
 * TechConstants.isClan reads a negative one as not Clan (:394-399); -2 is
 * T_ALLOWED_ALL.
 */

import { importBLKDefinition } from '@/services/units/importBLKDefinition';

const fighter = (level: string): string =>
  Object.entries({
    UnitType: 'AeroSpaceFighter',
    Name: 'Probe',
    Model: 'A',
    year: '2500',
    type: 'IS Level 4',
    motion_type: 'Aerodyne',
    tonnage: '50',
    SafeThrust: '5',
    heatsinks: '10',
    sink_type: '0',
    fuel: '400',
    engine_type: '0',
    armor_type: '39',
    armor_tech_level: level,
    armor: '30\n20\n20\n15',
  })
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>\n`)
    .join('');

describe('BLK fighter armor tech level', () => {
  it.each(['-2', '-1'])('loads level %s on the chassis side', async (level) => {
    const imported = await importBLKDefinition(fighter(level));
    if (!imported.success)
      throw new Error(imported.error.validationErrors?.join('; '));
    expect(imported.data.definition.armor).toMatchObject({ type: 'PRIMITIVE' });
    expect(imported.data.definition.componentTechBases).toBeUndefined();
  });

  it('still refuses a level that is not an integer', async () => {
    const imported = await importBLKDefinition(fighter('two'));
    expect(imported.success).toBe(false);
  });
});
