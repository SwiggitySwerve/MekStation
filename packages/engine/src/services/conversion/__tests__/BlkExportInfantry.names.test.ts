/**
 * MegaMek refuses a platoon whose weapon is not an infantry weapon
 * (BLKInfantryFile.java:119-141, 48fcb2f64), and reads "LRM 5" on a Clan
 * platoon as the Clan launcher. The editor's own labels are both.
 */

import {
  importBlkOrThrow,
  openFromContract,
} from '@/services/units/__tests__/infantryBlkRoundTrip.test-helpers';
import {
  rewriteCaveats,
  settingCaveats,
} from '@/services/units/unitDesignExportReadBack';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import {
  buildInfantryArmorKitPatch,
  buildInfantryMotivePatch,
} from '@/unit-editor/infantryStatePatches';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import {
  buildFieldGun,
  FIELD_GUN_CATALOG,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import { getInfantryWeaponTable } from '@/utils/construction/infantry/weaponTable';

import { getBlkExportService } from '../BlkExportServiceCore';

const platoon = (edit: Partial<InfantryState> = {}): InfantryState => ({
  ...createDefaultInfantryState({
    name: 'Probe A',
    techBase: TechBase.CLAN,
  }),
  ...edit,
});

function block(state: InfantryState, tag: string): string[] {
  const file = getBlkExportService().export(state);
  if (!file.content) throw new Error(file.errors.join('; '));
  const text = file.content.split(`<${tag}>\n`)[1]?.split(`\n</${tag}>`)[0];
  return text === undefined ? [] : text.split('\n');
}

it('writes the rifle of a new platoon as an infantry weapon', () => {
  expect(block(platoon(), 'Primary')).toEqual(['Rifle (Bolt-Action)']);
});

it.each([
  ['inf-auto-rifle', 'Auto-Rifle'],
  ['inf-laser-rifle', 'Laser Rifle'],
  ['inf-needler', 'Needler Rifle'],
  ['inf-gyrojet', 'Gyrojet Rifle'],
  ['inf-flamer', 'Flamer (Man-Portable)'],
  ['inf-srm2', 'SRM Launcher (Light)'],
  ['inf-lrm5', 'LRM Launcher'],
  ['inf-mg', 'Machine Gun (Light)'],
  ['inf-support-heavy-mg', 'Machine Gun (Portable)'],
  ['inf-support-laser', 'Support Laser'],
  ['inf-support-ppc', 'Particle Cannon (Support)'],
])('writes %s as %s, first or second weapon', (id, written) => {
  const weapon = getInfantryWeaponTable().find((entry) => entry.id === id);
  if (!weapon) throw new Error(`no editor weapon ${id}`);
  const state = platoon({
    primaryWeapon: weapon.name,
    primaryWeaponId: id,
    secondaryWeapon: weapon.name,
    secondaryWeaponId: id,
    secondaryWeaponCount: 1,
  });
  expect(block(state, 'Primary')).toEqual([written]);
  expect(block(state, 'Secondary')).toEqual([written]);
  // Read back, it is the same weapon.
  expect(findInfantryWeapon({ name: written })?.battleValue).toBe(
    findInfantryWeapon({ id })?.battleValue,
  );
});

it('keeps the weapon name of a loaded file', () => {
  const state = platoon({
    primaryWeapon: 'InfantryAssaultRifle',
    primaryWeaponId: 'InfantryAssaultRifle',
  });
  expect(block(state, 'Primary')).toEqual(['InfantryAssaultRifle']);
});

it('writes each added field gun as the Inner Sphere gun the editor offers', () => {
  const state = platoon({
    fieldGuns: FIELD_GUN_CATALOG.map((gun, index) => ({
      ...buildFieldGun(gun, 0),
      assignmentId: undefined,
      id: `gun-${index}`,
    })) as unknown as InfantryState['fieldGuns'],
  });
  expect(block(state, 'Field Guns Equipment')).toEqual([
    'IS Machine Gun',
    'IS Flamer',
    'Autocannon/2',
    'Autocannon/5',
    'Autocannon/10',
    'Autocannon/20',
    'ISLRM5',
    'ISLRM10',
    'ISLRM15',
    'ISLRM20',
    'ISSRM2',
    'ISSRM4',
    'ISSRM6',
  ]);
});

// MiscType.java:2564-2567: the ablative kit has a divisor of 1.0.
it.each([
  [InfantryArmorKit.STANDARD, 'Generic Infantry Kit'],
  [InfantryArmorKit.FLAK, 'Flak, Standard'],
  [InfantryArmorKit.ABLATIVE, 'Ablative, Standard'],
  [InfantryArmorKit.CLAN, 'Clan Armor Kit (All)'],
  [InfantryArmorKit.ENVIRONMENTAL, 'Environment Suit, Light'],
])('writes the %s kit by name, not as a divisor', (kit, written) => {
  const state = platoon();
  const file = { ...state, ...buildInfantryArmorKitPatch(state, kit) };
  expect(block(file, 'Troopers Equipment')).toEqual([written]);
  expect(block(file, 'armordivisor')).toEqual([]);
});

// The editor saved the divisor times that of the mount.
it.each([
  [undefined, 1.5],
  ['Beast:Donkey', 1.5],
  ['Beast:Elephant', 3],
  ['Beast:Hipposaur', 6],
])(
  'writes the ablative kit of a design on %s saved with the old divisor %s',
  (beastMount, damageDivisor) => {
    const state = platoon({
      armorKit: InfantryArmorKit.ABLATIVE,
      damageDivisor,
      ...(beastMount && { motionType: SquadMotionType.BEAST, beastMount }),
    });
    expect(block(state, 'Troopers Equipment')).toEqual(['Ablative, Standard']);
    expect(block(state, 'armordivisor')).toEqual([]);
  },
);

// Players may have files from before the names were corrected.
it.each(getInfantryWeaponTable().map((weapon) => [weapon.name, weapon.id]))(
  'imports a file that names the weapon "%s" as the same platoon',
  async (name, id) => {
    const file = getBlkExportService().export(
      platoon({ primaryWeapon: name, primaryWeaponId: id }),
    ).content;
    if (!file) throw new Error('no file');
    const older = file.replace(/<Primary>\n.*\n/, `<Primary>\n${name}\n`);
    const [was, is] = [
      await importBlkOrThrow(older),
      await importBlkOrThrow(file),
    ];
    expect(calculateUnitBV(was)).toBe(calculateUnitBV(is));
    expect(calculateUnitBV(was)).toBeGreaterThan(0);
  },
);

it('imports a file that names the field gun "LRM 5"', async () => {
  const gun = FIELD_GUN_CATALOG.find((entry) => entry.name === 'LRM 5');
  if (!gun) throw new Error('no LRM 5');
  const file = getBlkExportService().export(
    platoon({
      fieldGuns: [buildFieldGun(gun)] as unknown as InfantryState['fieldGuns'],
    }),
  ).content;
  if (!file) throw new Error('no file');
  const older = await importBlkOrThrow(file.replace('ISLRM5', 'LRM 5'));
  expect(calculateUnitBV(older)).toBe(
    calculateUnitBV(await importBlkOrThrow(file)),
  );
});

describe('the rounds of an added field gun', () => {
  const lines = (id: string, rounds?: number) => {
    const entry = findFieldGunById(id);
    if (!entry) throw new Error(`no gun ${id}`);
    const gun = buildFieldGun(entry, rounds);
    return block(platoon({ fieldGuns: [gun] }), 'Field Guns Equipment');
  };

  it.each([
    ['ac5', undefined, ['Autocannon/5', 'IS Ammo AC/5']],
    ['ac5', 40, ['Autocannon/5', 'IS Ammo AC/5', 'IS Ammo AC/5']],
    // BLKFile.java:279-287,361-364: a bin that is not full.
    ['lrm5', 30, ['ISLRM5', 'IS Ammo LRM-5', 'IS Ammo LRM-5:Shots6#']],
    ['srm4', 0, ['ISSRM4']],
    ['flamer', undefined, ['IS Flamer']],
  ])('%s with %s rounds', (id, rounds, expected) => {
    expect(lines(id, rounds)).toEqual(expected);
  });

  it('are one full bin of the catalog for every gun', () => {
    for (const gun of FIELD_GUN_CATALOG) {
      const bin = gun.ammoName ? getEquipmentEntry(gun.ammoName) : undefined;
      expect([gun.id, bin?.shotsPerTon ?? 0]).toEqual([
        gun.id,
        gun.defaultAmmoRounds,
      ]);
    }
  });

  it('read back as the saved setting, and a lost gun or bin does not', async () => {
    const saved = platoon({
      rulesLevel: RulesLevel.STANDARD,
      fieldGuns: [buildFieldGun(findFieldGunById('lrm5')!, 30)],
    });
    const written = getBlkExportService().export(saved).content ?? '';
    const caveats = async (file: string) =>
      settingCaveats(saved, openFromContract(await importBlkOrThrow(file)));
    expect(await caveats(written)).toEqual([]);
    expect(await caveats(written.replace('IS Ammo LRM-5\n', ''))).toEqual([
      expect.stringContaining('mounted installations differs'),
    ]);
    expect(await caveats(written.replace('ISLRM5\n', ''))).toEqual([
      expect.stringContaining('field guns differs'),
    ]);
  });

  it('are not added to the guns of a loaded platoon', () => {
    const loaded = platoon({
      mountedInstallations: [
        {
          id: 'inf-mount-0',
          equipmentId: 'autocannon-5',
          name: 'Autocannon/5',
          location: 'FIELD_GUNS',
          sourceRow: 0,
        },
        {
          id: 'inf-mount-1',
          equipmentId: 'ac-5-ammo',
          name: 'IS Ammo AC/5',
          location: 'FIELD_GUNS',
          sourceRow: 1,
        },
      ],
    });
    const entry = findFieldGunById('ac5')!;
    const own = {
      ...buildFieldGun(entry, 0),
      assignmentId: 'inf-mount-0',
      sourceRow: 0,
    };
    const added = { ...buildFieldGun(entry), sourceRow: null };
    expect(
      block({ ...loaded, fieldGuns: [own] }, 'Field Guns Equipment'),
    ).toEqual(['Autocannon/5', 'IS Ammo AC/5']);
    expect(
      block({ ...loaded, fieldGuns: [own, added] }, 'Field Guns Equipment'),
    ).toEqual(['Autocannon/5', 'IS Ammo AC/5', 'Autocannon/5', 'IS Ammo AC/5']);
  });
});

// MegaMek 48fcb2f64 keeps the kit and the anti-'Mech gear with the troopers'
// equipment (BLKInfantryFile.java:181-191, 242-260) and has no introductory
// Clan level (BLKFile.java:691-703, 1396-1408).
describe('warnings of a download', () => {
  const warnings = async (saved: InfantryState, change = (f: string) => f) => {
    const file = change(getBlkExportService().export(saved).content ?? '');
    const read = openFromContract(await importBlkOrThrow(file));
    return [
      ...settingCaveats(saved, read),
      ...rewriteCaveats(file, getBlkExportService().export(read)),
    ];
  };
  const kitted = (kit: InfantryArmorKit) => {
    const state = platoon({ rulesLevel: RulesLevel.STANDARD });
    return {
      ...state,
      ...buildInfantryArmorKitPatch(state, kit),
      isModified: false,
    };
  };
  const antiMech = {
    rulesLevel: RulesLevel.STANDARD,
    specialization: InfantrySpecialization.ANTI_MECH,
    hasAntiMechTraining: true,
  };

  it.each(Object.values(InfantryArmorKit))(
    'has none for the %s kit',
    async (kit) => {
      expect(await warnings(kitted(kit))).toEqual([]);
    },
  );

  it.each([
    ['specialization', antiMech],
    [
      'training',
      { rulesLevel: RulesLevel.STANDARD, hasAntiMechTraining: true },
    ],
  ])("has none for the anti-'Mech %s", async (_, edit) => {
    expect(await warnings(platoon(edit))).toEqual([]);
  });

  it('has none for a new Clan platoon', async () => {
    expect(
      await warnings(platoon({ rulesLevel: RulesLevel.INTRODUCTORY })),
    ).toEqual([]);
  });

  it('has none for movement points the design no longer uses', async () => {
    const fresh = platoon({ rulesLevel: RulesLevel.STANDARD });
    const jump = {
      ...fresh,
      ...buildInfantryMotivePatch(fresh, InfantryMotive.JUMP),
      groundMP: 3,
      isModified: false,
    };
    expect(await warnings(jump)).toEqual([]);
  });

  it('says so when the file loses the kit, the gear, the level or typed MP', async () => {
    const without = (line: string) => (file: string) =>
      file.replace(`${line}\n`, '');
    const [lostKit] = await warnings(
      kitted(InfantryArmorKit.SNEAK_IR),
      without('Sneak Suit (IR)'),
    );
    expect(lostKit).toContain('"Sneak Suit (IR)" in the save, not set in');
    const [lostGear] = await warnings(
      platoon(antiMech),
      without('AntiMekGear'),
    );
    expect(lostGear).toContain('has anti mech training is true in the save');
    expect(
      await warnings(platoon({ rulesLevel: RulesLevel.INTRODUCTORY }), (file) =>
        file.replace('Clan Level 2', 'Clan Level 3'),
      ),
    ).toEqual([expect.stringContaining('rules level')]);
    expect(
      await warnings(
        platoon({
          rulesLevel: RulesLevel.STANDARD,
          groundMP: 4,
          manualMPOverride: true,
        }),
      ),
    ).toEqual([expect.stringContaining('ground MP is 4 in the save')]);
  });
});
