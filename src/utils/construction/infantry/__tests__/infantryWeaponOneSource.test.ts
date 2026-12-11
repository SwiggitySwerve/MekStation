/**
 * One source for infantry weapon data (row 2.3.41): every editor weapon is a
 * view over one catalog infantry weapon, checked against pinned MegaMek
 * 48fcb2f64, so a bare name gets pinned facts whichever table it matches.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnitContract } from '@/types/contracts';

import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/stores/infantryState';

import {
  findCatalogInfantryWeapon,
  getInfantryBVWeapon,
} from '../catalogInfantryWeapon';
import { resolveInfantryWeapon } from '../infantryWeaponResolver';
import { mapInfantryDefinition } from '../libraryMapping';
import { findWeaponById, getInfantryWeaponTable } from '../weaponTable';

const unitsDir = join(process.cwd(), 'public/data/units/infantry');

function catalogInfantryState(file: string) {
  const definition = JSON.parse(
    readFileSync(join(unitsDir, file), 'utf8'),
  ) as IUnitContract;
  const config = mapInfantryDefinition(definition);
  return { ...createDefaultInfantryState(config), ...config };
}

describe('infantry weapon data has one source', () => {
  it('resolves a bare Gyrojet Rifle to the pinned weapon', () => {
    // InfantryRifleGyrojetRifleWeapon.java (48fcb2f64): infantryDamage 0.35,
    // infantryRange 1 (long 3). 10 pinned Beast Infantry BLKs name it bare.
    const pinned = {
      infantryDamage: 0.35,
      minimumRange: 0,
      shortRange: 0,
      mediumRange: 0,
      longRange: 3,
    };
    expect(resolveInfantryWeapon({ name: 'Gyrojet Rifle' })).toMatchObject(
      pinned,
    );
    expect(resolveInfantryWeapon({ id: 'inf-gyrojet' })).toMatchObject(pinned);
    expect(resolveInfantryWeapon({ id: 'gyrojet-rifle' })).toMatchObject(
      pinned,
    );
  });

  it('still resolves editor-made Laser Rifle and default Rifle refs', () => {
    const laser = resolveInfantryWeapon({ name: 'laser rifle' });
    expect(laser).toMatchObject({
      id: 'inf-laser-rifle',
      name: 'Laser Rifle',
      // InfantryRifleLaserWeapon.java: 0.28, infantryRange 2.
      infantryDamage: 0.28,
      longRange: 6,
    });
    expect(laser.editor?.damageDivisor).toBe(10);

    const state = createDefaultInfantryState();
    expect(state.primaryWeapon).toBe('Rifle');
    expect(state.primaryWeaponId).toBeUndefined();
    expect(
      resolveInfantryWeapon({
        id: state.primaryWeaponId,
        name: state.primaryWeapon,
      }),
    ).toMatchObject({
      id: 'inf-rifle',
      // InfantryRifleBoltActionWeapon.java: 0.14, infantryRange 1.
      infantryDamage: 0.14,
      longRange: 3,
    });
    expect(Number.isFinite(computeInfantryStateBV(state).final)).toBe(true);
  });

  it('gives every editor option its catalog weapon facts', () => {
    const table = getInfantryWeaponTable();
    expect(table.map((weapon) => weapon.catalogId)).toEqual([
      'rifle-bolt-action-registry',
      'infantryassaultrifle-registry',
      'laser-rifle-registry',
      'needler-rifle-m-g-flechette-registry',
      'gyrojet-rifle-registry',
      'flamer-man-portable-registry',
      'infantrysrmlight-registry',
      'infantrylrm-registry',
      'machine-gun-light-registry',
      'machine-gun-portable-registry',
      'support-laser-registry',
      'particle-cannon-support-registry',
    ]);
    for (const option of table) {
      const weapon = findCatalogInfantryWeapon(option.catalogId);
      expect(weapon?.id).toBe(option.catalogId);
      expect(option).toMatchObject({
        infantryDamage: weapon?.infantryDamage,
        rangeShort: weapon?.shortRange,
        rangeMedium: weapon?.mediumRange,
        rangeLong: weapon?.longRange,
        heat: weapon?.heat,
      });
      const { editor, ...facts } = resolveInfantryWeapon({ id: option.id });
      expect(editor).toBe(findWeaponById(option.id));
      expect(facts).toEqual({
        id: option.id,
        name: option.name,
        infantryDamage: weapon?.infantryDamage,
        minimumRange: weapon?.minimumRange,
        shortRange: weapon?.shortRange,
        mediumRange: weapon?.mediumRange,
        longRange: weapon?.longRange,
      });
    }
  });

  it('points an editor name that is also a catalog name at that weapon', () => {
    // Auto-Rifle, Laser Rifle, Gyrojet Rifle, LRM Launcher, Support Laser.
    const shared = getInfantryWeaponTable().filter((option) =>
      findCatalogInfantryWeapon(option.name),
    );
    expect(shared.map((option) => option.id)).toEqual([
      'inf-auto-rifle',
      'inf-laser-rifle',
      'inf-gyrojet',
      'inf-lrm5',
      'inf-support-laser',
    ]);
    for (const option of shared)
      expect(findCatalogInfantryWeapon(option.name)?.id).toBe(option.catalogId);
  });

  it('prices source-fact weapons with pinned BV and flags', () => {
    // getBV() and F_INF_SUPPORT / F_INF_ARCHAIC at 48fcb2f64.
    expect(getInfantryBVWeapon('Gyrojet Rifle')).toEqual({
      bv: 1.07, // InfantryRifleGyrojetRifleWeapon.java:70
      support: false,
      archaic: false,
    });
    expect(getInfantryBVWeapon('InfantryLRM')).toEqual({
      bv: 3.44, // InfantrySupportLRMWeapon.java:74
      support: true,
      archaic: false,
    });
    expect(getInfantryBVWeapon('Stunstick')).toEqual({
      bv: 0.06, // InfantryArchaicStunstickWeapon.java:70
      support: false,
      archaic: true,
    });
    expect(getInfantryBVWeapon('Sniper Rifle (Hammel Marksman)')).toEqual({
      bv: 0.28, // InfantrySniperRifleHammelMarksman.java:67
      support: false,
      archaic: false,
    });
    expect(() => getInfantryBVWeapon('Rifle')).toThrow(
      'Unresolved infantry BV weapon: Rifle',
    );
  });

  it('keeps pinned BV for catalog units priced by weapon name', () => {
    // Pinned calculateBattleValue(true, true, true) at 48fcb2f64.
    expect(
      computeInfantryStateBV(
        catalogInfantryState('beast-infantry-camel-gyrojet.json'),
      ).final,
    ).toBe(61);
    expect(
      computeInfantryStateBV(
        catalogInfantryState('foot-platoon-affs-sniper-detachment-2505+.json'),
      ).final,
    ).toBe(10);
  });
});
