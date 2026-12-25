import {
  ABSENT_ROTARY_AC_10_20_WEAPON_IDS,
  ammoCompatibilityGapClass,
  ammoItems,
  resolveEquipmentBV,
  weaponLookup,
} from './battlemechCombatCatalog.test-helpers';

it('keeps non-covered ammo compatibility rows out of covered ammo coverage', () => {
  const compatibleAmmoIds = new Set(
    ammoItems
      .filter((ammo) => ammoCompatibilityGapClass(ammo) === null)
      .map((ammo) => ammo.id),
  );
  const unsupportedRotaryAmmo = ammoItems
    .filter(
      (ammo) =>
        ammoCompatibilityGapClass(ammo) === 'unsupported-rotary-ac-10-20-ammo',
    )
    .sort((left, right) => left.id.localeCompare(right.id));
  expect(
    unsupportedRotaryAmmo.map((ammo) => ({
      id: ammo.id,
      compatibleWeaponIds: ammo.compatibleWeaponIds,
      coveredAmmo: compatibleAmmoIds.has(ammo.id),
      rulesLevel: ammo.rulesLevel,
      weaponLookup: weaponLookup(ammo.id),
    })),
  ).toEqual([
    {
      id: 'rotaryac10',
      compatibleWeaponIds: [],
      coveredAmmo: false,
      rulesLevel: 'STANDARD',
      weaponLookup: null,
    },
    {
      id: 'rotaryac20',
      compatibleWeaponIds: [],
      coveredAmmo: false,
      rulesLevel: 'STANDARD',
      weaponLookup: null,
    },
  ]);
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
