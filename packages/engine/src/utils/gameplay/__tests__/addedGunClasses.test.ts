/**
 * The added autocannons and the Rail Gun are ballistic, direct fire guns
 * wherever a weapon's kind is read from its name. MegaMek flags them so
 * (ACWeapon.java:80, GaussWeapon.java).
 */

import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { weaponHitKind } from '@/utils/gameplay/damage/specialArmor';
import { isDirectFireBallisticWeapon } from '@/utils/gameplay/specialWeaponMechanics/missileMechanics';
import { inferWeaponCategory } from '@/utils/gameplay/weaponAttackBuilder';

/** The added guns, and the light autocannons the catalog already had. */
const GUNS = [
  'ac-10i',
  'ac-15',
  'gac-2',
  'gac-4',
  'gac-6',
  'gac-8',
  'rail-gun',
  'lac-2',
  'lac-5',
  'lac-10',
  'lac-20',
  'lb-2-x-ac-thb',
  'lb-5-x-ac-thb',
  'lb-20-x-ac-thb',
  'ultra-ac-2-thb',
  'ultra-ac-10-thb',
  'ultra-ac-20-thb',
  'clan-rac-10',
  'clan-rac-20',
] as const;

const names = new Map(
  WEAPON_CATALOG_FILES.flatMap((file) => file.items ?? []).map((item) => [
    item.id,
    item.name,
  ]),
);

it.each(GUNS)('reads %s as a ballistic gun', (id) => {
  const name = String(names.get(id));
  expect({
    directFire: isDirectFireBallisticWeapon(name),
    category: inferWeaponCategory({ name, ammoPerTon: 10 }),
    hitKind: weaponHitKind(id, name),
  }).toEqual({
    directFire: true,
    category: WeaponCategory.BALLISTIC,
    hitKind: 'ballistic',
  });
});
