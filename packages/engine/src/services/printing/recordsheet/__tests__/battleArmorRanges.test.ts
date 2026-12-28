/**
 * A battle armor sheet prints a range only if it is longer than the one before
 * (StandardInventoryEntry.java:216-221, MegaMekLab 62bf19360382).
 */
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';

import { extractBattleArmorData } from '../dataExtractors.battleArmor';

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});

it.each([
  ['isbatubeartillery-registry', 'Tube Artillery (BA)', [2, '-', '-']],
  ['isbaheavymachinegun-registry', 'Heavy Machine Gun', [1, 2, '-']],
])('prints the ranges of %s', (equipmentId, name, ranges) => {
  const sheet = extractBattleArmorData({
    name: 'Squad',
    chassis: 'Squad',
    model: 'Test',
    tonnage: 5,
    techBase: 'IS',
    rulesLevel: 'Standard',
    era: 'Dark Age',
    equipment: [{ equipmentId, name, location: 'Body' }],
  } as unknown as Parameters<typeof extractBattleArmorData>[0]);
  const row = sheet.equipment?.[0];
  expect([row?.short, row?.medium, row?.long]).toEqual(ranges);
});
