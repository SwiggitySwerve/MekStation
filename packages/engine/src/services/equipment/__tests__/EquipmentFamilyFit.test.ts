import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { getEquipmentLoader } from '../EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../EquipmentLookupService';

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
  getEquipmentLoader().clear();
  resetEquipmentLookupService();
  await getEquipmentLookupService().initialize();
});

const {
  BATTLEMECH,
  PROTOMECH,
  VEHICLE,
  VTOL,
  SUPPORT_VEHICLE,
  AEROSPACE,
  CONVENTIONAL_FIGHTER,
  SMALL_CRAFT,
  BATTLE_ARMOR,
} = UnitType;
/** Every family whose editor has an equipment picker. */
const FAMILIES = [
  BATTLEMECH,
  PROTOMECH,
  VEHICLE,
  VTOL,
  SUPPORT_VEHICLE,
  AEROSPACE,
  CONVENTIONAL_FIGHTER,
  SMALL_CRAFT,
  BATTLE_ARMOR,
];
const GROUND = [BATTLEMECH, VEHICLE, VTOL, SUPPORT_VEHICLE];
const AERO = [AEROSPACE, CONVENTIONAL_FIGHTER, SMALL_CRAFT];

/** The families whose picker offers the item, launcher and ammunition apart. */
function offeredTo(id: string, ammo = false): UnitType[] {
  return FAMILIES.filter((family) =>
    getEquipmentLookupService()
      .getBrowserEquipment(family)
      .some(
        (item) =>
          item.id === id &&
          (item.category === EquipmentCategory.AMMUNITION) === ammo,
      ),
  );
}

it.each([
  // Misc items: MiscType's family flags at 48fcb2f64.
  ['c3iunit', GROUND],
  ['c3slaveunit', GROUND],
  ['c3-boosted-slave', GROUND],
  ['battlearmorc3', [BATTLE_ARMOR]],
  ['bc3i', [BATTLE_ARMOR]],
  ['active-probe-light', [BATTLE_ARMOR]],
  ['guardian-ecm', [...GROUND, ...AERO]],
  ['targeting-computer', [...GROUND, AEROSPACE, CONVENTIONAL_FIGHTER]],
  ['tsm', [BATTLEMECH]],
  ['supercharger', [BATTLEMECH, VEHICLE, SUPPORT_VEHICLE]],
  // Weapons: capital weapons and racks that only smaller or larger units carry.
  ['naval-ppc-light-registry', []],
  ['naval-autocannon-nac-10-registry', []],
  ['mrm-1-registry', []],
  ['bamrm1', [BATTLE_ARMOR]],
  ['islongtom-registry', [...GROUND, SMALL_CRAFT]],
])('offers %s only to the families that can mount it', (id, families) => {
  expect(offeredTo(id)).toEqual(families);
});

it.each([
  ['ba-ammo-lrm-1', [BATTLE_ARMOR]],
  [
    'lrm-ammo',
    [BATTLEMECH, PROTOMECH, VEHICLE, VTOL, SUPPORT_VEHICLE, ...AERO],
  ],
  ['clan-machine-gun-ammo-proto', [PROTOMECH]],
  // AmmoType.canAeroUse: no special munitions on an aerospace unit.
  [
    'ammo-lrm-5-semi-guided',
    [BATTLEMECH, PROTOMECH, VEHICLE, VTOL, SUPPORT_VEHICLE],
  ],
  // Official units of these families carry them, whatever the flags say.
  [
    'is-lb-2-x-ac-ammo-registry',
    [
      BATTLEMECH,
      PROTOMECH,
      VEHICLE,
      VTOL,
      SUPPORT_VEHICLE,
      CONVENTIONAL_FIGHTER,
    ],
  ],
  [
    'isarrowivhomingammo-registry',
    [BATTLEMECH, PROTOMECH, VEHICLE, VTOL, SUPPORT_VEHICLE, SMALL_CRAFT],
  ],
])('offers the ammunition %s only where it can be loaded', (id, families) => {
  expect(offeredTo(id, true)).toEqual(families);
});

// The catalog's own special rounds: no MegaMek name leads to these ids.
it.each([
  'ac-2-ap-ammo',
  'ac-5-ap-ammo',
  'ac-2-precision-ammo',
  'lb-2-x-ammo',
  'lb-5-x-ammo',
  'lrm-fragmentation-ammo',
  'lrm-swarm-ammo',
  'lrm-thunder-ammo',
  'srm-fragmentation-ammo',
  'srm-inferno-ammo',
  'srm-tandem-charge-ammo',
])('offers the special round %s to no aerospace unit', (id) => {
  expect(offeredTo(id, true)).toEqual([
    BATTLEMECH,
    PROTOMECH,
    VEHICLE,
    VTOL,
    SUPPORT_VEHICLE,
  ]);
});

it('keeps Taser Ammo for battle armor, which carries it in official units', () => {
  expect(offeredTo('taser-ammo-registry', true)).toContain(BATTLE_ARMOR);
});

it('still finds an item that a picker no longer offers', () => {
  expect(getEquipmentLookupService().getById('c3iunit')?.weight).toBe(2.5);
});
