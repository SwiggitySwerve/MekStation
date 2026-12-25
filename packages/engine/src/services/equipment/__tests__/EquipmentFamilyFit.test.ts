import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createAmmoWeaponMatcher,
  isWeaponCategory,
} from '@/utils/equipment/ammunitionCompatibility';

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
  // One Claw for both technologies (MiscType.java:3982-4010); `claws` is an
  // older second record that only saved designs still have.
  ['claw', [BATTLEMECH]],
  ['claws', []],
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
    'ammo-lrm-5',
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

// AmmoType.canAeroUse, AmmoType.java:2374.
it.each([
  'ac-2-ap-ammo',
  'ac-5-ap-ammo',
  'ac-2-precision-ammo',
  'lb-2-x-ammo',
  'lb-5-x-ammo',
  'ammo-lrm-5-fragmentation',
  'clan-ammo-lrm-20-swarm',
  'ammo-lrm-10-thunder',
  'clan-ammo-srm-2-fragmentation',
  'ammo-srm-6-inferno',
  'ammo-srm-4-tandem-charge',
])('offers the special round %s to no aerospace unit', (id) => {
  expect(offeredTo(id, true)).toEqual([
    BATTLEMECH,
    PROTOMECH,
    VEHICLE,
    VTOL,
    SUPPORT_VEHICLE,
  ]);
});

// The catalog has each of these for every launcher size, as MegaMek does.
it.each([
  'atm-standard-ammo',
  'atm-er-ammo',
  'atm-he-ammo',
  'lrm-ammo',
  'lrm-fragmentation-ammo',
  'lrm-swarm-ammo',
  'lrm-thunder-ammo',
  'mrm-ammo',
  'srm-ammo',
  'srm-fragmentation-ammo',
  'srm-inferno-ammo',
  'srm-tandem-charge-ammo',
  'streak-srm-ammo',
])('offers %s, which names no launcher size, to no unit', (id) => {
  expect(offeredTo(id, true)).toEqual([]);
  expect(getEquipmentLookupService().getById(id)?.id).toBe(id);
});

it.each(['long-tom', 'sniper', 'thumper'])(
  'offers the Copperhead round of the %s to ground units only',
  (gun) => {
    const families = offeredTo(`copperhead-${gun}-ammo`, true);
    expect(families).toContain(BATTLEMECH);
    expect(families).toContain(VEHICLE);
    expect(families).not.toContain(AEROSPACE);
  },
);

it.each([1, 2, 4, 8])(
  "offers both rounds of the 'Mech Mortar %d to BattleMechs and vehicles",
  (size) => {
    for (const round of [
      `is-ammo-sg-mortar-${size}`,
      `is-ammo-sc-mortar-${size}-registry`,
      `clan-ammo-sc-mortar-${size}-registry`,
    ])
      expect(offeredTo(round, true)).toEqual(
        expect.arrayContaining([BATTLEMECH, VEHICLE]),
      );
  },
);

// MegaMek has no such weapons, so a unit's file would lose them.
it.each(['improved-small-laser', 'improved-medium-laser'])(
  'offers %s to no unit and still knows its record',
  (id) => {
    expect(offeredTo(id)).toEqual([]);
    expect(getEquipmentLookupService().getById(id)?.id).toBe(id);
  },
);

it('keeps Taser Ammo for battle armor, which carries it in official units', () => {
  expect(offeredTo('taser-ammo-registry', true)).toContain(BATTLE_ARMOR);
});

it('still finds an item that a picker no longer offers', () => {
  expect(getEquipmentLookupService().getById('c3iunit')?.weight).toBe(2.5);
});

// Official units of these families carry them (mm-data 50f7efef).
it.each([
  ['case', [...GROUND, AEROSPACE, CONVENTIONAL_FIGHTER]],
  ['modulararmor', [...GROUND, AEROSPACE, CONVENTIONAL_FIGHTER]],
  ['artemisiv', [...GROUND, ...AERO]],
  ['harjel', GROUND],
  [
    'blue-shield-particle-field-damper',
    [...GROUND, AEROSPACE, CONVENTIONAL_FIGHTER],
  ],
  ['droneoperatingsystem', [...GROUND, AEROSPACE, CONVENTIONAL_FIGHTER]],
  ['bulldozer', [VEHICLE, SUPPORT_VEHICLE]],
  ['mast-mount', [VTOL, SUPPORT_VEHICLE]],
  ['reconcamera', [BATTLEMECH, PROTOMECH, ...GROUND.slice(1), ...AERO]],
  ['light-active-probe', [BATTLEMECH, PROTOMECH, ...GROUND.slice(1), ...AERO]],
  ['parafoil', [BATTLE_ARMOR]],
  ['camo-system-registry', [BATTLE_ARMOR]],
  ['is-ba-ecm-registry', [BATTLE_ARMOR]],
  ['baisangelecmsuite-registry', [BATTLE_ARMOR]],
  ['angel-ecm', [BATTLEMECH, PROTOMECH, ...GROUND.slice(1), ...AERO]],
])('offers %s to every family that can mount it', (id, families) => {
  expect(offeredTo(id)).toEqual(families);
});

it.each([
  // Another tab sets these.
  'babasicmanipulator',
  'jump-jet-ba',
  'baapmount',
  'protomek-myomer-booster',
  'flotationhull',
  'tracks',
  // Armor is chosen by type.
  'is-reflective-registry',
  // The list offers this item under another id.
  'cltargeting-computer-registry',
  'industrial-triple-strength-myomer',
])('keeps %s out of every equipment list', (id) => {
  expect(offeredTo(id)).toEqual([]);
});

it.each([
  // The customizer cannot size these yet.
  ['liquid-storage', BATTLEMECH],
  ['extended-fuel-tank', VEHICLE],
  // Its size cannot be set, and this round has no weight per shot.
  ['mission-equipment-storage', BATTLE_ARMOR],
  ['clan-torpedo-lrm5', BATTLE_ARMOR],
  // TestTank.legalForMotiveType: not on a VTOL.
  ['minesweeper', VTOL],
])('does not offer %s to a %s', (id, family) => {
  expect(offeredTo(id)).not.toContain(family);
});

it('offers a weapon that the catalog also keeps as a misc record once', () => {
  const hatchets = getEquipmentLookupService()
    .getBrowserEquipment(BATTLEMECH)
    .filter((item) => item.id === 'hatchet');
  expect(hatchets.map((item) => item.category)).toEqual([
    EquipmentCategory.PHYSICAL_WEAPON,
  ]);
});

// AmmoType.java:17147-17156: one ammunition type per size for both tech bases.
it.each([1, 2, 4, 8])(
  "shows every round of its size to each 'Mech Mortar %d",
  (size) => {
    const items = getEquipmentLookupService().getAllEquipment();
    const isRound = ({ category }: IEquipmentItem) =>
      category === EquipmentCategory.AMMUNITION;
    const ofSize = (pattern: RegExp) =>
      items.map(({ id }) => id).filter((id) => pattern.test(id));
    const rounds = ofSize(new RegExp(`-s[cg]-mortar-${size}(-registry)?$`));
    expect(rounds).toHaveLength(3);
    const guns = ofSize(new RegExp(`mech-mortar-${size}(-registry)?$`));
    expect(guns.length).toBeGreaterThan(1);
    for (const gun of guns) {
      const fires = createAmmoWeaponMatcher([gun], items);
      const fired = items
        .filter((item) => isRound(item) && fires(item))
        .map(({ id }) => id);
      expect([gun, fired.sort()]).toEqual([gun, rounds.sort()]);
    }
  },
);

describe('battle armor rounds', () => {
  const offered = () =>
    getEquipmentLookupService().getBrowserEquipment(BATTLE_ARMOR);

  // The browser hides a round when no weapon on the list fires it.
  it('each have a launcher on the battle armor list', () => {
    const items = offered();
    const fires = createAmmoWeaponMatcher(
      items.filter((i) => isWeaponCategory(i.category)).map((i) => i.id),
      getEquipmentLookupService().getAllEquipment(),
    );
    const rounds = items.filter(
      (i) => i.category === EquipmentCategory.AMMUNITION,
    );
    expect(rounds.length).toBeGreaterThan(20);
    expect(rounds.filter((i) => !fires(i)).map((i) => i.id)).toEqual([]);
  });

  // AmmoType.java:14724-14737 (48fcb2f64): one 10 kg shot, not a ton.
  it.each([
    ['ba-srm1', 0.01],
    ['isbatubeartilleryammo-registry', 0.03],
  ])('show the weight of a new bin of %s', (id, tons) => {
    expect(offered().find((i) => i.id === id)?.weight).toBeCloseTo(tons, 5);
  });
});

// UnitUtil.canUseAmmo and AmmoType.canAeroUse (48fcb2f64): a fighter takes no
// inferno or magnetic pulse iATM round and no special Narc pod.
it.each([
  ['clan-ammo-iatm-6-iiw', false],
  ['clan-ammo-iatm-6-he', true],
  ['inarc-ecm-pods', false],
])('offers %s to a BattleMech; to a fighter: %s', (id, toFighters) => {
  expect(offeredTo(id, true)).toContain(BATTLEMECH);
  expect(offeredTo(id, true).includes(AEROSPACE)).toBe(toFighters);
});

it('offers a coolant pod to Mechs and fighters, and one Narc pod record', () => {
  expect(offeredTo('coolant-pod-registry', true)).toEqual([
    BATTLEMECH,
    AEROSPACE,
    CONVENTIONAL_FIGHTER,
  ]);
  expect(offeredTo('narc-pods', true)).toEqual([]);
  expect(offeredTo('narc-ammo', true)).toContain(BATTLEMECH);
});
