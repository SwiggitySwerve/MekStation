import {
  ABSENT_ROTARY_AC_10_20_WEAPON_IDS,
  resolveEquipmentBV,
  weaponLookup,
} from './battlemechCombatCatalog.test-helpers';

it('keeps non-covered ammo compatibility rows out of covered ammo coverage', () => {
  expect(
    ABSENT_ROTARY_AC_10_20_WEAPON_IDS.map((weaponId) => ({
      weaponId,
      equipmentBvResolved: resolveEquipmentBV(weaponId).resolved,
      weaponLookup: weaponLookup(weaponId),
    })),
  ).toEqual(
    ABSENT_ROTARY_AC_10_20_WEAPON_IDS.map((weaponId) => ({
      weaponId,
      equipmentBvResolved: false,
      weaponLookup: null,
    })),
  );
});
