/** Which launchers a round fits, over the committed catalog. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '@/services/equipment/EquipmentLookupService';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createAmmoWeaponMatcher,
  isWeaponCategory,
  needsNoLauncher,
  requiresExternalAmmunition,
} from '../ammunitionCompatibility';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

let catalog: readonly IEquipmentItem[];
beforeAll(async () => {
  getEquipmentLoader().clear();
  resetEquipmentLookupService();
  await getEquipmentLookupService().initialize();
  catalog = getEquipmentLookupService().getAllEquipment();
});

const isRound = (item: IEquipmentItem) =>
  item.category === EquipmentCategory.AMMUNITION;
const roundsFor = (...weaponIds: string[]) =>
  catalog
    .filter(isRound)
    .filter(createAmmoWeaponMatcher(weaponIds, catalog))
    .map((item) => item.id);

// AmmoType.isAmmoValid, AmmoType.java:17147-17156 (48fcb2f64): a round fits the
// launchers of its ammunition type and rack size.
it.each([
  ['atm-6', ['clan-ammo-atm-6', 'clan-ammo-atm-6-er', 'clan-ammo-atm-6-he']],
  [
    'iatm-9',
    ['', '-er', '-he', '-iiw', '-imp'].map((kind) => `clan-ammo-iatm-9${kind}`),
  ],
  ['arrow-iv-launcher', ['arrowivammo']],
  ['clan-lb-5-x-ac', ['clan-lb-5-x-cluster']],
  ['narc', ['narc-explosivepods']],
  [
    'inarc',
    ['ecm', 'explosive', 'haywire', 'nemesis'].map(
      (pod) => `inarc-${pod}-pods`,
    ),
  ],
])('%s takes every round of its type and rack size', (weaponId, rounds) => {
  expect(roundsFor(weaponId)).toEqual(expect.arrayContaining(rounds));
});

it('keeps rounds of another rack size, type or rule set away', () => {
  expect(roundsFor('atm-6')).not.toContain('clan-ammo-atm-9');
  expect(roundsFor('atm-6')).not.toContain('clan-ammo-iatm-6');
  // AC_LBX_THB and AC_ULTRA_THB are types of their own (AmmoType.java:118-119).
  expect(roundsFor('lb-5-x-ac', 'uac-10')).toEqual(
    expect.not.arrayContaining(['lb-5-x-ac-ammo-thb', 'ultra-ac-10-ammo-thb']),
  );
  // A primitive launcher claims its own round.
  expect(roundsFor('lrm-10')).not.toContain('ammo-lrm-10-primitive');
});

it('gives artillery shells to no rifle and a bin to no one-shot launcher', () => {
  const rifles = catalog
    .filter((item) => /^sniper-rifle/.test(item.id))
    .map((item) => item.id);
  expect(rifles.length).toBeGreaterThan(0);
  expect(roundsFor(...rifles)).toEqual([]);
  expect(roundsFor('narcbeacon-os', 'improvednarc-os')).toEqual([]);
  const gauss = catalog.find((item) => item.id === 'baapgaussrifle');
  expect(gauss && requiresExternalAmmunition(gauss, catalog)).toBe(false);
});

it('leaves only rounds without a launcher out of the picker of a BattleMech', () => {
  const offered = getEquipmentLookupService().getBrowserEquipment(
    UnitType.BATTLEMECH,
  );
  const matches = createAmmoWeaponMatcher(
    offered.filter((item) => isWeaponCategory(item.category)).map((i) => i.id),
    catalog,
  );
  const hidden = offered.filter(
    (item) => isRound(item) && !needsNoLauncher(item) && !matches(item),
  );
  // Capital, ProtoMech and small torpedo racks have launchers, for other units.
  const everyLauncher = createAmmoWeaponMatcher(
    catalog.filter((item) => isWeaponCategory(item.category)).map((i) => i.id),
    catalog,
  );
  expect(
    hidden
      .filter((item) => !everyLauncher(item))
      .map((item) => item.id)
      .sort(),
  ).toEqual(NO_LAUNCHER);
});

/** The catalog has none of the launchers MegaMek has for these. */
const NO_LAUNCHER = [
  'ammo-ac-15',
  'ammo-gac-2',
  'ammo-gac-4',
  'ammo-gac-6',
  'ammo-gac-8',
  'ammo-lac-10',
  'ammo-lac-20',
  'lb-2-x-ac-ammo-thb',
  'lb-2-x-cluster-ammo-thb',
  'lb-20-x-ac-ammo-thb',
  'lb-20-x-cluster-ammo-thb',
  'lb-5-x-ac-ammo-thb',
  'lb-5-x-cluster-ammo-thb',
  'rotaryac10',
  'rotaryac20',
  'ultra-ac-10-ammo-thb',
  'ultra-ac-2-ammo-thb',
  'ultra-ac-20-ammo-thb',
];
