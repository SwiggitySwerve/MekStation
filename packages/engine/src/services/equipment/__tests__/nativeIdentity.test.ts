import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { normalizeEquipmentId } from '@/utils/construction/equipmentBV/normalization';

import { resolveStaticEquipmentAlias } from '../aliases/static';
import { getEquipmentLookupService } from '../EquipmentLookupService';
import { getEquipmentRegistry } from '../EquipmentRegistry';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
it.each([
  'clan-flamer',
  'flamer',
  'watchdog-cews',
  'gauss-ammo',
  'lb-2-x-ammo',
])('preserves exact catalog ID %s', (id) => {
  expect(normalizeEquipmentId(id)).toBe(id);
});

it.each(['NovaCEWS:OMNI', 'ISERFlamer:OMNI', 'CLERFlamer:OMNI'])(
  'retains native identity after mount qualifiers: %s',
  (name) => {
    expect(normalizeEquipmentId(name)).toBe(
      normalizeEquipmentId(name.split(':')[0]),
    );
  },
);

it.each([
  ['medium-vsp', 'medium-vsp-laser'],
  ['large-vsp', 'large-vsp-laser'],
  ['small-vsp', 'small-vsp-laser'],
  ['c3-boosted-system-master', 'c3-boosted-master'],
  ['ultra-ac-5', 'uac-5'],
  ['rotary-ac-5', 'rac-5'],
  ['pulse-medium-laser', 'medium-pulse-laser'],
  ['extended-range-medium-laser', 'er-medium-laser'],
])('the registry finds %s as %s', (name, id) => {
  expect(getEquipmentRegistry().lookup(name).equipment?.id).toBe(id);
});

it.each([
  ['c3-boosted-system-master', 'c3-boosted-master'],
  ['c3-master-boosted-with-tag', 'c3-boosted-master'],
  ['improved-c3-computer', 'c3i'],
  ['small-vsp-laser', undefined],
])('the static alias %s names the catalog item %s', (alias, id) => {
  expect(resolveStaticEquipmentAlias(alias)).toBe(id);
});

it.each(['small', 'medium', 'large'])(
  'keeps the Clan side of the %s pulse laser slug',
  (size) => {
    expect(getWeaponData(`clan-pulse-${size}-laser`)?.id).toBe(
      `clan-${size}-pulse-laser`,
    );
    expect(normalizeEquipmentId(`clan-pulse-${size}-laser`)).toBe(
      `clan-${size}-pulse-laser`,
    );
  },
);
