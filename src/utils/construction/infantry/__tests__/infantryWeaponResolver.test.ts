import {
  resolveInfantryWeapon,
  UnresolvedInfantryWeaponError,
} from '../infantryWeaponResolver';
import { findWeaponById } from '../weaponTable';

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('resolveInfantryWeapon', () => {
  it('resolves an editor id to its editor table entry', () => {
    const editor = findWeaponById('inf-srm2');
    expect(resolveInfantryWeapon({ id: 'inf-srm2' })).toEqual({
      id: 'inf-srm2',
      name: 'SRM Launcher',
      infantryDamage: 0.57,
      minimumRange: 0,
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      editor,
    });
  });

  it('resolves an editor display name case-insensitively', () => {
    expect(resolveInfantryWeapon({ name: ' support ppc ' }).id).toBe(
      'inf-support-ppc',
    );
  });

  it('resolves a catalog weapon to pinned facts by id or by name', () => {
    // InfantryRifleAutoRifleWeapon.java (48fcb2f64).
    const expected = {
      id: 'infantryassaultrifle-registry',
      infantryDamage: 0.52,
      minimumRange: 0,
      shortRange: 1,
      mediumRange: 2,
      longRange: 3,
    };
    const byId = resolveInfantryWeapon({ id: 'infantryassaultrifle' });
    const byName = resolveInfantryWeapon({ name: 'InfantryAssaultRifle' });
    expect(byId).toMatchObject(expected);
    expect(byName).toMatchObject({ ...expected, name: 'InfantryAssaultRifle' });
    expect(byId.editor).toBeUndefined();
  });

  it('keeps a catalog weapon distinct from an editor weapon of the same name', () => {
    // Catalog units carry catalog ids; a bare name stays the editor's weapon.
    expect(
      resolveInfantryWeapon({ id: 'gyrojet-rifle', name: 'Gyrojet Rifle' }),
    ).toMatchObject({ id: 'gyrojet-rifle-registry', infantryDamage: 0.35 });
    expect(resolveInfantryWeapon({ name: 'Gyrojet Rifle' })).toMatchObject({
      id: 'inf-gyrojet',
      infantryDamage: 0.14,
    });
  });

  it('refuses equipment that is not an infantry weapon', () => {
    for (const name of ['Medium Laser', 'Machine Gun Array', 'ac5'])
      expect(thrown(() => resolveInfantryWeapon({ id: name }))).toBeInstanceOf(
        UnresolvedInfantryWeaponError,
      );
  });

  it('names the reference it could not resolve', () => {
    const error = thrown(() =>
      resolveInfantryWeapon({ id: 'no-such-weapon', name: 'Phaser' }),
    );
    expect(error).toBeInstanceOf(UnresolvedInfantryWeaponError);
    expect(error).toMatchObject({
      name: 'UnresolvedInfantryWeaponError',
      message:
        "Infantry weapon 'no-such-weapon' / 'Phaser' is not an editor or catalog infantry weapon",
      reference: { id: 'no-such-weapon', name: 'Phaser' },
    });
  });

  it('refuses an empty reference', () => {
    expect(thrown(() => resolveInfantryWeapon({}))).toMatchObject({
      message:
        'Infantry weapon (none) is not an editor or catalog infantry weapon',
    });
  });
});
