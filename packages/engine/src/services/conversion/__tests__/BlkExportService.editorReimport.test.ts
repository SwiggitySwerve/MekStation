/**
 * A BLK file imported, opened in the editor state, exported and imported
 * again keeps its mounts and armor facts.
 */

import { getBlkExportService } from '@/services/conversion/BlkExportService';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';

const blocks = (entries: Record<string, string>): string =>
  Object.entries(entries)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>\n`)
    .join('');

async function importDefinition(text: string) {
  const imported = await importBLKDefinition(text);
  if (!imported.success)
    throw new Error(
      [imported.error.message, ...(imported.error.validationErrors ?? [])].join(
        '; ',
      ),
    );
  return imported.data.definition;
}

/** Import, edit nothing, export as the editor does, and import that file. */
async function reimport(text: string) {
  const first = await importDefinition(text);
  const family = first.family as keyof typeof UNIT_DEFINITION_FAMILIES;
  const store = UNIT_DEFINITION_FAMILIES[family].store;
  if (!store || store === 'battlemech') throw new Error(`no store: ${family}`);
  const editor = mapFamilyState(store, first, {
    source: 'custom',
    id: first.id,
    family,
  });
  if (editor.store === 'capital') throw new Error('view only');
  const written = getBlkExportService().export(editor.state);
  if (!written.content) throw new Error(written.errors.join('; '));
  return {
    first,
    second: await importDefinition(written.content),
    content: written.content,
  };
}

const mounts = (equipment: unknown): string[] =>
  (equipment as { name: string; location: string }[])
    .map((mount) => `${mount.location}: ${mount.name}`)
    .sort();

describe('BLK editor export read back', () => {
  it('keeps ProtoMek Body mounts and the stated armor tech level', async () => {
    const { first, second } = await reimport(
      blocks({
        UnitType: 'ProtoMek',
        Name: 'Probe',
        Model: 'A',
        year: '3063',
        type: 'Clan Level 2',
        motion_type: 'Biped',
        tonnage: '5.0',
        cruiseMP: '5',
        armor_type: '18',
        armor_tech_level: '2',
        armor: '3\n7\n2\n2\n4\n3',
        'Body Equipment': 'Clan Ammo SRM-2 (10)',
        'Torso Equipment': 'CLSRM2',
        'Main Gun Equipment': 'CLHeavySmallLaser',
      }),
    );

    expect(mounts(second.equipment)).toEqual(mounts(first.equipment));
    expect(mounts(second.equipment)).toContain('BODY: Clan Ammo SRM-2 (10)');
    expect(second.armor).toEqual(first.armor);
  });

  it('writes each vehicle mount qualifier once', async () => {
    const { first, second } = await reimport(
      blocks({
        UnitType: 'Tank',
        Name: 'Probe',
        Model: 'B',
        year: '3075',
        type: 'IS Level 3',
        motion_type: 'Tracked',
        Tonnage: '50',
        cruiseMP: '4',
        engine_type: '0',
        armor_type: '0',
        armor: '20\n15\n15\n10',
        omni: '1',
        'Front Equipment': 'Medium Laser:OMNI',
        'Right Equipment': 'Machine Gun (Light)(PT):SIZE:1.0',
        'Left Equipment':
          'Support Laser (Semi-Portable):OMNI:SIZE:1.0\nSmall Laser',
        'Rear Equipment': 'Flamer (Vehicle)',
      }),
    );

    expect(mounts(second.equipment)).toEqual(mounts(first.equipment));
  });

  it('writes a squad with its equipment sizes and quirks', async () => {
    const { first, second } = await reimport(
      blocks({
        UnitType: 'BattleArmor',
        Name: 'Probe',
        Model: 'C',
        year: '3075',
        type: 'IS Level 3',
        chassis: 'biped',
        'Trooper Count': '4',
        weightclass: '2',
        motion_type: 'Leg',
        cruiseMP: '1',
        armor_type: '28',
        armor: '5',
        'Squad Equipment':
          'Mission Equipment Storage:Body:SIZE:5.0\nCLBALightMG:RA',
        role: 'Ambusher',
        source: 'TR:3075',
        quirks: 'non_standard',
        weaponQuirks: 'accurate:Squad:1:CLBALightMG',
      }),
    );

    const names = (equipment: unknown) =>
      (equipment as { name: string }[]).map((mount) => mount.name);
    expect(names(second.equipment)).toEqual(names(first.equipment));
    // The squad's editor keeps the file's role, source and quirks in its library source.
    expect(second).toMatchObject({ role: 'Ambusher', source: 'TR:3075' });
    expect(second.quirks).toEqual(['non_standard']);
    expect(second.weaponQuirks).toEqual({
      'Squad:1:CLBALightMG': ['accurate'],
    });
  });

  it('writes the role, source book and quirks a vehicle carries', async () => {
    const { first, second, content } = await reimport(
      blocks({
        UnitType: 'Tank',
        Name: 'Probe',
        Model: 'D',
        year: '3075',
        type: 'IS Level 3',
        motion_type: 'Tracked',
        Tonnage: '50',
        cruiseMP: '4',
        engine_type: '0',
        armor_type: '0',
        armor: '20\n15\n15\n10',
        role: 'Missile Boat',
        source: 'TR:3075',
        quirks: 'easy_maintain\nobsolete:2580',
        weaponQuirks: 'accurate:FR:0:ISMediumLaser',
        'Front Equipment': 'Medium Laser',
      }),
    );

    expect(second).toMatchObject({ role: 'Missile Boat', source: 'TR:3075' });
    expect(content.match(/<quirks>/g)).toHaveLength(1);
    expect(second.quirks).toEqual(['easy_maintain', 'obsolete:2580']);
    expect(second.weaponQuirks).toEqual(first.weaponQuirks);
    expect(second.weaponQuirks).toEqual({
      'FR:0:ISMediumLaser': ['accurate'],
    });
  });

  // Clan technology has no Level 1, and MegaMek refuses a file that says so.
  it('writes a Clan introductory platoon as Clan Level 2', () => {
    const state = {
      ...createDefaultInfantryState(),
      techBase: TechBase.CLAN,
      rulesLevel: RulesLevel.INTRODUCTORY,
    };
    expect(getBlkExportService().export(state).content).toContain(
      '<type>\nClan Level 2\n</type>',
    );
  });
});
