import {
  addedAmmoIds,
  withAddedAmmoGroups,
  EXPECTED_BATTLEMECH_AMMO_GAP_IDS,
  EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS,
  EXPECTED_SCOPE_SPLIT_AMMO_GAP_IDS,
  EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS,
  ammoCompatibilityGapClass,
  ammoIdsByGapClass,
  ammoItems,
  familyItems,
  ids,
} from './battlemechCombatCatalog.test-helpers';

it('classifies official ammo rows without compatible weapon refs as explicit gaps', () => {
  expect({
    'battlemech-ammo-missing-compatible-weapon-refs': ammoIdsByGapClass(
      'battlemech-ammo-missing-compatible-weapon-refs',
    ),
    'unsupported-rotary-ac-10-20-ammo': ammoIdsByGapClass(
      'unsupported-rotary-ac-10-20-ammo',
    ),
    'duplicate-runtime-id': ammoIdsByGapClass('duplicate-runtime-id'),
  }).toEqual(withAddedAmmoGroups(EXPECTED_BATTLEMECH_AMMO_GAP_IDS));
  expect({
    'non-battlemech-aerospace-capital-ammo': ammoIdsByGapClass(
      'non-battlemech-aerospace-capital-ammo',
    ),
    'non-battlemech-battle-armor': ammoIdsByGapClass(
      'non-battlemech-battle-armor',
    ),
    'non-battlemech-protomech': ammoIdsByGapClass('non-battlemech-protomech'),
    'unsupported-aquatic-torpedo-ammo': ammoIdsByGapClass(
      'unsupported-aquatic-torpedo-ammo',
    ),
    'unsupported-artillery-ammo': ammoIdsByGapClass(
      'unsupported-artillery-ammo',
    ),
  }).toEqual(withAddedAmmoGroups(EXPECTED_SCOPE_SPLIT_AMMO_GAP_IDS));
  expect(ammoIdsByGapClass('experimental-empty-compatible-row')).toEqual(
    [
      ...EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS,
      ...addedAmmoIds('experimental-empty-compatible-row'),
    ].sort(),
  );
  // Unofficial bins: 101 -> 90 -> 79. The three half-ton MG records now declare
  // compatible weapons (owner ruling 2026-11-02 q1), 11 bins took their Java
  // twins' launchers, and earlier ammo-mg-full came to feed both machine guns
  // (AmmoType.java:17147-17155).
  expect(ammoIdsByGapClass('unofficial-empty-compatible-row')).toEqual(
    [
      ...EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS,
      ...addedAmmoIds('unofficial-empty-compatible-row'),
    ].sort(),
  );
  const experimentalEmptyCompatibleAmmo = ammoItems.filter(
    (ammo) =>
      ammoCompatibilityGapClass(ammo) === 'experimental-empty-compatible-row',
  );
  const unofficialEmptyCompatibleAmmo = ammoItems.filter(
    (ammo) =>
      ammoCompatibilityGapClass(ammo) === 'unofficial-empty-compatible-row',
  );

  expect(
    experimentalEmptyCompatibleAmmo.every(
      (ammo) => ammo.rulesLevel === 'EXPERIMENTAL',
    ),
  ).toBe(true);
  expect(
    unofficialEmptyCompatibleAmmo.every(
      (ammo) => ammo.rulesLevel === 'UNOFFICIAL',
    ),
  ).toBe(true);
  const officialRotaryACWeaponIds = ids(familyItems(/\bRotary AC\b/i));
  const officialRotaryAC10Or20WeaponIds = ids(
    familyItems(/\bRotary AC\/(?:10|20)\b/i),
  );
  const unsupportedRotaryAmmo = ammoItems.filter(
    (ammo) =>
      ammoCompatibilityGapClass(ammo) === 'unsupported-rotary-ac-10-20-ammo',
  );

  expect(officialRotaryACWeaponIds).toEqual([
    'clan-rac-10',
    'clan-rac-2',
    'clan-rac-20',
    'clan-rac-5',
    'rac-2',
    'rac-5',
  ]);
  expect(officialRotaryACWeaponIds).not.toEqual(
    expect.arrayContaining(['rac-10', 'rac-20']),
  );
  // Only the Clan has a Rotary AC/10 and /20, so the two older bins stay empty.
  expect(officialRotaryAC10Or20WeaponIds).toEqual([
    'clan-rac-10',
    'clan-rac-20',
  ]);
  expect(
    unsupportedRotaryAmmo.map((ammo) => ({
      id: ammo.id,
      name: ammo.name,
      compatibleWeaponIds: ammo.compatibleWeaponIds,
      rulesLevel: ammo.rulesLevel,
    })),
  ).toEqual([
    {
      id: 'rotaryac10',
      name: 'Rotary AC/10 Ammo',
      compatibleWeaponIds: [],
      rulesLevel: 'STANDARD',
    },
    {
      id: 'rotaryac20',
      name: 'Rotary AC/20 Ammo',
      compatibleWeaponIds: [],
      rulesLevel: 'STANDARD',
    },
  ]);
});
