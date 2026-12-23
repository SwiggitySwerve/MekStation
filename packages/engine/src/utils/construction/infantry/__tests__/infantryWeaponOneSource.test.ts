/**
 * One source for infantry weapon data: every editor weapon is a
 * view over one catalog infantry weapon, checked against pinned MegaMek
 * 48fcb2f64, so a bare name gets pinned facts whichever table it matches.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnitContract } from '@/types/contracts';

import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';

import {
  initializeCatalog,
  loadEquipmentCatalog,
  resetCatalogCache,
} from '../../equipmentBV/catalogLoader';
import { getNativeInfantryWeaponTraits } from '../../equipmentBV/nativeWeaponFlags';
import { findCatalogInfantryWeapon } from '../catalogInfantryWeapon';
import {
  getInfantryBVWeapon,
  resolveInfantryWeapon,
} from '../infantryWeaponResolver';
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

/** Every catalog infantry weapon: allowed only on Infantry, with weapon facts. */
function catalogInfantryWeapons() {
  return [...loadEquipmentCatalog().values()].flatMap((entry) => {
    const weapon = findCatalogInfantryWeapon(entry.id);
    return weapon ? [{ entry, weapon }] : [];
  });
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
      // Generic TM p.273 needler: InfantryRifleNeedlerWeapon.java.
      'needler-rifle-registry',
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
        battleValue: weapon?.battleValue,
        support: weapon?.support,
        archaic: weapon?.archaic,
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
    // The editor's Rifle is the bolt-action rifle.
    expect(getInfantryBVWeapon('Rifle')).toEqual({
      bv: 0.43,
      support: false,
      archaic: false,
    });
    expect(() => getInfantryBVWeapon('Phaser')).toThrow(
      "Infantry weapon 'Phaser' is not an editor or catalog infantry weapon",
    );
  });

  it('prices every catalog infantry weapon with its catalog BV and pinned flags', () => {
    // No name -> BV copy may come back for any weapon (AGENTS.md invariant 1).
    const weapons = catalogInfantryWeapons();
    expect(weapons.length).toBeGreaterThan(100);
    // "Machine Gun (Light)" also names the Battle Armor light MG (balightmg);
    // no pinned BLK uses that name, so only its id reaches the infantry one.
    const shadowed = weapons.filter(
      ({ entry, weapon }) =>
        findCatalogInfantryWeapon(weapon.name)?.id !== entry.id,
    );
    expect(shadowed.map(({ entry }) => entry.id)).toEqual([
      'machine-gun-light-registry',
    ]);
    for (const { entry, weapon } of weapons) {
      const pinned = {
        bv: entry.battleValue,
        ...getNativeInfantryWeaponTraits(entry.id),
      };
      expect([entry.id, getInfantryBVWeapon(entry.id)]).toEqual([
        entry.id,
        pinned,
      ]);
      if (!shadowed.some((row) => row.entry === entry))
        expect([entry.id, getInfantryBVWeapon(weapon.name)]).toEqual([
          entry.id,
          pinned,
        ]);
    }
  });

  it('gives every catalog infantry weapon and editor option heat 0', () => {
    // InfantryWeapon.java:92 (48fcb2f64) sets heat = 0; all 371 pinned
    // infantry weapons keep it.
    for (const { entry, weapon } of catalogInfantryWeapons())
      expect([entry.id, weapon.heat]).toEqual([entry.id, 0]);
    for (const option of getInfantryWeaponTable())
      expect([option.id, option.heat]).toEqual([option.id, 0]);
  });

  it('rebuilds the editor table when the catalog is replaced or reset', () => {
    expect(findWeaponById('inf-needler')?.infantryDamage).toBe(0.23);
    const entries = [...loadEquipmentCatalog().values()].map((entry) =>
      entry.id === 'needler-rifle-registry' ? { ...entry, damage: 0.5 } : entry,
    );
    try {
      initializeCatalog(entries);
      expect(findWeaponById('inf-needler')?.infantryDamage).toBe(0.5);
      expect(resolveInfantryWeapon({ id: 'inf-needler' }).infantryDamage).toBe(
        0.5,
      );
    } finally {
      resetCatalogCache();
    }
    expect(findWeaponById('inf-needler')?.infantryDamage).toBe(0.23);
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
