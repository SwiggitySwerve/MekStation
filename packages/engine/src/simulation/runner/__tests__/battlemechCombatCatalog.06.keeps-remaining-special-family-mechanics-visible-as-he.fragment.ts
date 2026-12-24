import {
  electronicsItems,
  familyItems,
  ids,
  itemText,
  miscellaneousItems,
  toAIWeapon,
  weaponLookup,
} from './battlemechCombatCatalog.test-helpers';

it('gives every official MML an SRM and an LRM mode and names the other special families', () => {
  const mmlLaunchers = familyItems(/\bMML\b/i);
  const narcLaunchers = familyItems(/\bNARC\b|\biNARC\b|\bNarc\b/i);
  const amsSystems = familyItems(/\bAnti-Missile System\b|\bAMS\b/i);
  const plasmaCannons = familyItems(/\bPlasma Cannon\b/i);
  const tagDesignators = electronicsItems.filter((item) =>
    /\bTAG\b/i.test(itemText(item)),
  );
  const artemisFcs = miscellaneousItems.filter((item) =>
    /\bArtemis\b/i.test(itemText(item)),
  );

  for (const item of mmlLaunchers) {
    const catalogWeapon = weaponLookup(item.id as string);
    expect(catalogWeapon).not.toBeNull();
    if (!catalogWeapon) continue;

    const aiWeapon = toAIWeapon(catalogWeapon, 0);
    expect(aiWeapon.damage).toBeGreaterThan(0);
    expect(aiWeapon.firingModes).toMatchObject({
      kind: 'ammo-mode',
      defaultModeId: 'srm',
    });
    expect(aiWeapon.firingModes?.modes.map((mode) => mode.id)).toEqual([
      'srm',
      'LRM',
    ]);
  }

  expect(ids(narcLaunchers)).toContain('narc');
  expect(ids(amsSystems)).toContain('ams');
  expect(ids(plasmaCannons)).toEqual(['clan-plasma-cannon']);
  expect(ids(tagDesignators)).toContain('tag');
  expect(ids(artemisFcs)).toEqual(['artemisiv', 'artemisivproto', 'artemisv']);
});
