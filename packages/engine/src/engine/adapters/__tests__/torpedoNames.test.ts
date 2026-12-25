/**
 * LRT and SRT launchers keep their own names in a battle and stay missile
 * launchers to every rule that reads the name. MegaMek 48fcb2f64a1b:
 * LRTWeapon.java:54-63 and SRTWeapon.java:58-64 are missile weapons that take
 * Artemis; only the LRT fires indirectly.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { extractWeapons } from '@/engine/adapters/CompendiumAdapter.weapons';
import { mountAmmoWeaponType } from '@/utils/gameplay/ammoTracking/state';
import {
  clusterRackSize,
  isMissileClusterWeapon,
} from '@/utils/gameplay/clusterWeapons/missileRack';
import { projectileDamageGroups } from '@/utils/gameplay/clusterWeapons/projectileDamage';
import { isIndirectFireCapable } from '@/utils/gameplay/indirectFire';
import {
  isArtemisCompatibleMissileWeapon,
  isMissileWeapon,
  isNarcCompatibleMissileWeapon,
} from '@/utils/gameplay/specialWeaponMechanics/missileMechanics';

const catalog = (file: string): IFullUnit =>
  JSON.parse(
    readFileSync(join('public/data/units/battlemechs', file), 'utf8'),
  ) as IFullUnit;

const torpedoesOf = (file: string) =>
  adaptUnitFromData(catalog(file))
    .weapons.filter((weapon) => weapon.isTorpedo)
    .map((weapon) => weapon.name);

describe('torpedo launcher names', () => {
  it.each([
    ['5-civil-war/standard/Blackjack BJ2-OU.json', 'LRT 5'],
    ['5-civil-war/standard/Vulture U.json', 'LRT 15 (Clan)'],
    ['5-civil-war/standard/Raptor RTX1-OU.json', 'SRT 4'],
    ['5-civil-war/standard/Daishi U.json', 'SRT 6 (Clan)'],
  ])('%s carries its %s', (file, name) => {
    expect(torpedoesOf(file)).toContain(name);
  });

  // An Inner Sphere vehicle lists them so; the records have no range on land.
  it.each([
    ['lrt-20-registry', { name: 'LRT 20', shortRange: 7, longRange: 21 }],
    ['issrt2os', { shortRange: 3, longRange: 9, isOneShot: true }],
    ['issrt4ios-registry', { name: 'SRT 4', longRange: 9, isOneShot: true }],
    ['lrt-5-i-os-registry', { name: 'LRT 5', longRange: 21, isOneShot: true }],
  ])('the %s of a vehicle is a torpedo launcher', (id, facts) => {
    const [weapon] = extractWeapons([{ id, location: 'FRONT' }], 'unit', {});
    expect(weapon).toMatchObject({ isTorpedo: true, ...facts });
    expect(weapon.name).toMatch(/^[LS]RT \d/);
    expect(mountAmmoWeaponType(weapon.id)?.ammoWeaponType).toBe(
      weapon.ammoWeaponType,
    );
  });

  it('gives every one-shot launcher of a vehicle its single salvo', () => {
    const [weapon] = extractWeapons(
      [{ id: 'issrm4os', location: 'FRONT' }],
      'unit',
      {},
    );
    expect(weapon).toMatchObject({ longRange: 9, isOneShot: true });
  });

  it.each(['CLLRT10', 'ISSRT6', 'lrt-15', 'clan-srt-4'])(
    'the %s mount rolls on the cluster table as a missile launcher',
    (id) => {
      const [weapon] = extractWeapons(
        [{ id, location: 'LEFT_ARM' }],
        'unit',
        {},
      );
      const rack = Number(/\d+$/.exec(id)?.[0]);

      expect(weapon.name).toMatch(/^[LS]RT \d/);
      expect(isMissileWeapon(weapon.name)).toBe(true);
      expect(isMissileWeapon(weapon.id)).toBe(true);
      expect(isMissileClusterWeapon(weapon.id, weapon.name)).toBe(true);
      expect(clusterRackSize(weapon.id, weapon.name)).toBe(rack);
    },
  );

  // Names of battles stored before the launchers kept theirs.
  it.each(['LRM 15', 'SRM 4 (Clan)', 'LRT 15', 'SRT 4 (Clan)'])(
    '%s takes Artemis and Narc',
    (name) => {
      expect(isArtemisCompatibleMissileWeapon(name)).toBe(true);
      expect(isNarcCompatibleMissileWeapon(name)).toBe(true);
    },
  );

  it('lets an LRT fire indirectly and not an SRT', () => {
    expect(isIndirectFireCapable('unit-lrt-15-1', 'LRT 15')).toBe(true);
    expect(isIndirectFireCapable('unit-srt-4-1', 'SRT 4')).toBe(false);
  });

  it.each([
    ['LRT 10', 1, [5, 3]],
    ['SRT 6', 2, [2, 2, 2, 2]],
  ])('%s hits land in the groups of its family', (name, each, groups) => {
    expect(
      projectileDamageGroups({
        weaponId: 'torpedo',
        weaponName: name,
        perProjectile: each,
        landedDamage: 8,
        optionalRules: undefined,
      }),
    ).toEqual(groups);
  });

  it('does not read a torpedo launcher into a unit name', () => {
    expect(isMissileWeapon('Sarath SRTH-1O')).toBe(false);
    expect(isMissileClusterWeapon('gun', 'Sarath SRTH-1O')).toBe(false);
  });
});
