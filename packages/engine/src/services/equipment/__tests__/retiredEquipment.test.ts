import { equipmentNameResolver } from '@/services/conversion/EquipmentNameResolver';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  lookupAmmoShots,
  lookupWeapon,
} from '@/services/printing/recordsheet/equipmentUtils';
import { resolveEquipmentId } from '@/services/units/unitLoaderService/equipmentResolution';
import {
  hydrateAmmoStateFromFullUnit,
  oneShotAmmoState,
} from '@/simulation/runner/UnitHydrationAmmo';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { resolveNativeAmmoBin } from '@/utils/construction/battleValueAmmo';
import { hasNativeWeaponBVFlag } from '@/utils/construction/equipmentBV/nativeWeaponFlags';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBV/resolution';
import {
  AMMUNITION_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';
import { hasAmmoForWeapon } from '@/utils/gameplay/ammoTracking/state';

/**
 * The catalog held 64 items twice. The record under the retired id is gone, and
 * everything saved with that id must find the record that remains.
 */
import registryRouting from '../../../../../../public/data/equipment/registry-routing.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

const weapons = Object.entries(registryRouting.retiredIds.weapons);
const ammunition = Object.entries(registryRouting.retiredIds.ammunition);
const idsOf = (files: readonly { items?: readonly object[] }[]) =>
  files.flatMap((file) =>
    (file.items ?? []).map((item) => (item as { id: string }).id),
  );

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

it('retires 31 weapons and 33 bins, each for one record of its kind', () => {
  expect([weapons.length, ammunition.length]).toEqual([31, 33]);
  for (const [rows, files] of [
    [weapons, WEAPON_CATALOG_FILES],
    [ammunition, AMMUNITION_CATALOG_FILES],
  ] as const) {
    const ids = idsOf(files);
    for (const [old, id] of rows) {
      expect(ids).not.toContain(old);
      expect(ids.filter((one) => one === id)).toEqual([id]);
    }
  }
});

it.each(weapons)('finds weapon %s as %s', (old, id) => {
  const loader = getEquipmentLoader();
  expect(loader.getById(old)).toBe(loader.getWeaponById(id));
  expect(loader.getWeaponById(old)?.id).toBe(id);
  expect(loader.getAmmunitionById(old)).toBeNull();
  expect(getEquipmentLookupService().getById(old)?.id).toBe(id);
  expect(getEquipmentRegistry().lookup(old).equipment?.id).toBe(id);
  expect(getEquipmentEntry(old)?.id).toBe(id);
  expect(equipmentNameResolver.resolve(old, old).equipmentId).toBe(id);
  expect(lookupWeapon(loader.getAllWeapons(), old, old)?.id).toBe(id);
  expect(hasNativeWeaponBVFlag(old, 'directFire')).toBe(
    hasNativeWeaponBVFlag(id, 'directFire'),
  );
});

it.each(ammunition)('finds bin %s as %s, never a launcher', (old, id) => {
  const loader = getEquipmentLoader();
  const bin = loader.getAmmunitionById(id);
  expect(loader.getById(old)).toBe(bin);
  expect(loader.getAmmunitionById(old)).toBe(bin);
  expect(loader.getWeaponById(old)).toBeNull();
  for (const found of [
    getEquipmentLookupService().getById(old),
    equipmentNameResolver.resolve(old, old).equipment,
    ...[undefined, [], [old]].map(
      (slots) =>
        resolveEquipmentId(old, TechBase.CLAN, TechBaseMode.CLAN, slots)
          .equipmentDef,
    ),
  ])
    expect(found).toMatchObject({
      id,
      category: EquipmentCategory.AMMUNITION,
    });
  expect(getEquipmentRegistry().lookup(old).equipment).toBe(bin);
  expect(getAmmunitionEntry(old)?.id).toBe(id);
  expect(lookupAmmoShots(loader.getAllAmmunition(), old, old)).toBe(
    bin?.shotsPerTon,
  );
});

it('feeds a launcher from a bin stored under the retired id', () => {
  const stored = {
    bin: {
      binId: 'bin',
      weaponType: 'isbarl4-registry',
      location: 'none',
      remainingRounds: 1,
      maxRounds: 1,
      isExplosive: false,
    },
  };
  expect(hasAmmoForWeapon(stored, 'rl4', false)).toBe(true);
  expect(hasAmmoForWeapon(stored, 'rl2', false)).toBe(false);
});

// A stored campaign finds a unit's rounds left by the name of the bin.
it('keeps the bin names that stored campaigns and battles hold', () => {
  const rockets = [
    { id: 'asura-isbarl4-1', ammoWeaponType: 'rl4', isOneShot: true },
    { id: 'asura-isbarl4-registry-2', ammoWeaponType: 'rl4', isOneShot: true },
    { id: 'asura-rl2-1', ammoWeaponType: 'rl2', isOneShot: true },
  ];
  expect(Object.keys(oneShotAmmoState(rockets))).toEqual([
    'one-shot-isbarl4-registry-1',
    'one-shot-isbarl4-registry-2',
    'one-shot-rl2-1',
  ]);
  const bins = (id: string) =>
    Object.keys(
      hydrateAmmoStateFromFullUnit({
        id: 'saved',
        chassis: 'Saved',
        unitType: 'Vehicle',
        techBase: 'CLAN',
        equipment: [{ id, isAmmo: true, location: 'Body' }],
      } as unknown as Parameters<typeof hydrateAmmoStateFromFullUnit>[0]) ?? {},
    );
  expect(bins('clapgaussrifle-ammo-registry')).toEqual([
    'body-0-clapgaussrifle-ammo-registry',
  ]);
  expect(bins('apgaussrifle')).toEqual(['body-0-apgaussrifle']);
});

// Ten of these ids do not say "ammo", and four are a launcher's as well: the
// saved mount's own flag tells the battle that it is a bin.
it.each(ammunition)(
  'loads the same rounds from bin %s as from %s',
  (old, id) => {
    const bin = resolveNativeAmmoBin(id, undefined, true);
    expect(bin).toMatchObject({ ammoId: id });
    expect(resolveNativeAmmoBin(old)).toEqual(bin);
  },
);
