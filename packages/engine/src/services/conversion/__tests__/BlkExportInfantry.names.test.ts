/**
 * MegaMek refuses a platoon whose weapon is not an infantry weapon
 * (BLKInfantryFile.java:119-141, 48fcb2f64), and reads "LRM 5" on a Clan
 * platoon as the Clan launcher. The editor's own labels are both.
 */

import { importBlkOrThrow } from '@/services/units/__tests__/infantryBlkRoundTrip.test-helpers';
import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { buildInfantryArmorKitPatch } from '@/unit-editor/infantryStatePatches';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  buildFieldGun,
  FIELD_GUN_CATALOG,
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
      ...buildFieldGun(gun),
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
  expect(block(file, 'armorKit')).toEqual([written]);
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
    expect(block(state, 'armorKit')).toEqual(['Ablative, Standard']);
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
