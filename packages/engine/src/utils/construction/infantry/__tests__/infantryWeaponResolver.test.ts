/** @spec openspec/specs/infantry-unit-system/spec.md */
import {
  getInfantryBVWeapon,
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

describe('catalog weapon BV availability', () => {
  it('keeps a listed zero BV distinct from an absent weapon price', () => {
    // MegaMek 48fcb2f64, InfantrySupportSnubNoseSupportPPCWeapon.java:64.
    const listed = 'Support PPC (Snub-Nose)';
    expect(getInfantryBVWeapon(listed).bv).toBe(0);
    expect(getInfantryBVWeapon(listed.toLowerCase()).bv).toBe(0);
    const error = thrown(() => getInfantryBVWeapon('Phaser'));
    expect(error).toBeInstanceOf(UnresolvedInfantryWeaponError);
    expect(error).toMatchObject({ reference: { name: 'Phaser' } });
  });
});

describe('resolveInfantryWeapon', () => {
  it('resolves an editor id to its editor entry and catalog facts', () => {
    // InfantrySupportSRMLightWeapon.java (48fcb2f64): 0.57, infantryRange 2.
    const editor = findWeaponById('inf-srm2');
    expect(resolveInfantryWeapon({ id: 'inf-srm2' })).toEqual({
      id: 'inf-srm2',
      name: 'SRM Launcher',
      infantryDamage: 0.57,
      minimumRange: 0,
      shortRange: 0,
      mediumRange: 0,
      longRange: 6,
      battleValue: 2.91,
      support: true,
      archaic: false,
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

  it('gives a bare editor name the facts of the catalog weapon it views', () => {
    // A catalog id keeps the catalog identity; a bare name is the editor
    // option, with the same pinned facts.
    expect(
      resolveInfantryWeapon({ id: 'gyrojet-rifle', name: 'Gyrojet Rifle' }),
    ).toMatchObject({ id: 'gyrojet-rifle-registry', infantryDamage: 0.35 });
    expect(resolveInfantryWeapon({ name: 'Gyrojet Rifle' })).toMatchObject({
      id: 'inf-gyrojet',
      infantryDamage: 0.35,
    });
  });

  it('refuses equipment that is not an infantry weapon', () => {
    for (const name of ['Medium Laser', 'Machine Gun Array', 'ac5'])
      expect(thrown(() => resolveInfantryWeapon({ id: name }))).toBeInstanceOf(
        UnresolvedInfantryWeaponError,
      );
  });

  it('refuses a curated placeholder that has neither damage nor range', () => {
    // weapons/ballistic-other.json carries 38 SMG and sniper rows at damage 0,
    // ranges 0/0/0; pinned InfantrySMGBoudicca4.java has 0.27 / range 1.
    for (const reference of [
      { name: 'SMG (Boudicca-4)' },
      { id: 'smg-boudicca-4' },
      { id: 'sniper-rifle-barton-amr-standard' },
    ])
      expect(thrown(() => resolveInfantryWeapon(reference))).toBeInstanceOf(
        UnresolvedInfantryWeaponError,
      );
  });

  it('keeps pinned weapons with zero damage or zero range', () => {
    // InfantrySupportTAGWeapon.java: damage 0, ranges 3/6/9 (8 catalog units).
    expect(resolveInfantryWeapon({ id: 'infantrytag' })).toMatchObject({
      id: 'infantrytag-registry',
      infantryDamage: 0,
      longRange: 9,
    });
    // A same-hex weapon: real damage, every range 0.
    expect(resolveInfantryWeapon({ id: 'auto-pistol' })).toMatchObject({
      id: 'auto-pistol-registry',
      longRange: 0,
    });
    // Curated with its real damage and range (7 catalog units).
    expect(
      resolveInfantryWeapon({ id: 'sniper-rifle-hammel-marksman' }),
    ).toMatchObject({ infantryDamage: 0.28, longRange: 12 });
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
