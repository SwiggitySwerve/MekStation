/** Every published battle armor stays within its weapon limits in the editor. */
import fs from 'fs';
import path from 'path';

import type { IUnitContract } from '@/types/contracts';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapBattleArmorDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';

import { battleArmorWeaponLimits } from '../sourceCritical';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

const FOLDER = 'public/data/units/battlearmor';

beforeAll(() => getEquipmentRegistry().initialize());

it('accepts the weapons of every published suit', () => {
  const files = (
    JSON.parse(fs.readFileSync(path.join(FOLDER, 'index.json'), 'utf8')) as {
      units: { path: string }[];
    }
  ).units.map((unit) => unit.path);
  const unopened: string[] = [];
  const over: string[] = [];
  let weapons = 0;
  for (const name of files) {
    const definition = {
      ...JSON.parse(fs.readFileSync(path.join(FOLDER, name), 'utf8')),
      family: 'battlearmor',
    } as IUnitContract;
    let state;
    try {
      state = mapBattleArmorDefinitionToState(definition);
    } catch (error) {
      unopened.push(`${name}: ${String(error)}`);
      continue;
    }
    for (const { location, antiMek, antiPersonnel } of battleArmorWeaponLimits(
      state,
    )) {
      weapons += antiMek.used;
      if (antiMek.used > antiMek.max || antiPersonnel.used > antiPersonnel.max)
        over.push(
          `${name} ${location} ${antiMek.used}/${antiMek.max} ${antiPersonnel.used}/${antiPersonnel.max}`,
        );
    }
  }
  expect(files.length).toBeGreaterThan(1000);
  expect(weapons).toBeGreaterThan(files.length);
  expect({ unopened, over }).toEqual({ unopened: [], over: [] });
});
