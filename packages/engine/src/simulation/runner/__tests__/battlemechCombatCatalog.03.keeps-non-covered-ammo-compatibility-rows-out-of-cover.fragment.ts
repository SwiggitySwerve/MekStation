import {
  addedAmmoIds,
  EXPECTED_BATTLEMECH_COMPATIBLE_AMMO_IDS,
  EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS,
  EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS,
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
  const emptyCompatibleClassifications = [
    {
      classification: 'experimental-empty-compatible-row',
      expectedIds: [
        ...EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS,
        ...addedAmmoIds('experimental-empty-compatible-row'),
      ].sort(),
      rulesLevel: 'EXPERIMENTAL',
    },
    {
      classification: 'unofficial-empty-compatible-row',
      expectedIds: [
        ...EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS,
        ...addedAmmoIds('unofficial-empty-compatible-row'),
      ].sort(),
      rulesLevel: 'UNOFFICIAL',
    },
  ] satisfies readonly {
    readonly classification:
      | 'experimental-empty-compatible-row'
      | 'unofficial-empty-compatible-row';
    readonly expectedIds: readonly string[];
    readonly rulesLevel: string;
  }[];

  expect(Array.from(compatibleAmmoIds).sort()).toEqual(
    [...EXPECTED_BATTLEMECH_COMPATIBLE_AMMO_IDS, ...addedAmmoIds(null)].sort(),
  );

  for (const {
    classification,
    expectedIds,
    rulesLevel,
  } of emptyCompatibleClassifications) {
    const rows = ammoItems
      .filter((ammo) => ammoCompatibilityGapClass(ammo) === classification)
      .sort((left, right) => left.id.localeCompare(right.id));

    expect(rows.map((ammo) => ammo.id)).toEqual(expectedIds);
    expect(
      rows.map((ammo) => ({
        id: ammo.id,
        compatibleWeaponIds: ammo.compatibleWeaponIds,
        coveredAmmo: compatibleAmmoIds.has(ammo.id),
        rulesLevel: ammo.rulesLevel,
      })),
    ).toEqual(
      expectedIds.map((id) => ({
        id,
        compatibleWeaponIds: [],
        coveredAmmo: false,
        rulesLevel,
      })),
    );
  }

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
