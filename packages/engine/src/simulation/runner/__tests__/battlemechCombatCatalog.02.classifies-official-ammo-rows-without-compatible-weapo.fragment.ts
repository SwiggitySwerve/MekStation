import type {
  AmmoCompatibilityGapClass,
  AmmoCompatibilitySupportId,
} from './battlemechCombatCatalog.test-helpers';

import {
  addedAmmoIds,
  withAddedAmmoGroups,
  withAddedAmmoCounts,
  EXPECTED_BATTLEMECH_AMMO_GAP_IDS,
  EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS,
  EXPECTED_SCOPE_SPLIT_AMMO_GAP_IDS,
  EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS,
  ammoCompatibilityGapClass,
  ammoIdsByGapClass,
  ammoItems,
  countBy,
  familyItems,
  ids,
} from './battlemechCombatCatalog.test-helpers';

it('classifies official ammo rows without compatible weapon refs as explicit gaps', () => {
  const ammoClasses: AmmoCompatibilitySupportId[] = ammoItems.map(
    (ammo) => ammoCompatibilityGapClass(ammo) ?? 'battlemech-compatible-ammo',
  );
  const gapClasses = ammoClasses.filter(
    (classification): classification is AmmoCompatibilityGapClass =>
      classification !== 'battlemech-compatible-ammo',
  );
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
  const nonstandardEmptyCompatibleAmmo = [
    ...experimentalEmptyCompatibleAmmo,
    ...unofficialEmptyCompatibleAmmo,
  ];

  expect(experimentalEmptyCompatibleAmmo).toHaveLength(
    EXPECTED_EXPERIMENTAL_EMPTY_COMPATIBLE_AMMO_IDS.length +
      addedAmmoIds('experimental-empty-compatible-row').length,
  );
  expect(unofficialEmptyCompatibleAmmo).toHaveLength(
    EXPECTED_UNOFFICIAL_EMPTY_COMPATIBLE_AMMO_IDS.length +
      addedAmmoIds('unofficial-empty-compatible-row').length,
  );
  expect(
    nonstandardEmptyCompatibleAmmo.filter(
      (ammo) => ammo.compatibleWeaponIds.length > 0,
    ),
  ).toEqual([]);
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
  expect(
    countBy(nonstandardEmptyCompatibleAmmo.map((ammo) => ammo.rulesLevel)),
  ).toEqual({
    EXPERIMENTAL: 39 + addedAmmoIds('experimental-empty-compatible-row').length,
    UNOFFICIAL: 90 + addedAmmoIds('unofficial-empty-compatible-row').length, // was 101: the three half-ton MG records now declare compatible weapons (owner ruling 2026-11-02 q1); was 98: ammo-mg-full feeds both machine guns (AmmoType.java:17147-17155)
  });
  expect(countBy(gapClasses)).toEqual(
    withAddedAmmoCounts({
      'battlemech-ammo-missing-compatible-weapon-refs': 7,
      'duplicate-runtime-id': 12,
      'experimental-empty-compatible-row': 39,
      'non-battlemech-aerospace-capital-ammo': 8,
      'non-battlemech-battle-armor': 17,
      'non-battlemech-protomech': 38,
      'unsupported-aquatic-torpedo-ammo': 11,
      'unsupported-artillery-ammo': 9,
      'unsupported-rotary-ac-10-20-ammo': 2,
      'unofficial-empty-compatible-row': 90,
    }),
  );
  const officialRotaryACWeaponIds = ids(familyItems(/\bRotary AC\b/i));
  const officialRotaryAC10Or20WeaponIds = ids(
    familyItems(/\bRotary AC\/(?:10|20)\b/i),
  );
  const unsupportedRotaryAmmo = ammoItems.filter(
    (ammo) =>
      ammoCompatibilityGapClass(ammo) === 'unsupported-rotary-ac-10-20-ammo',
  );

  expect(officialRotaryACWeaponIds).toEqual([
    'clan-rac-2',
    'clan-rac-5',
    'rac-2',
    'rac-5',
  ]);
  expect(officialRotaryACWeaponIds).not.toEqual(
    expect.arrayContaining(['rac-10', 'rac-20']),
  );
  expect(officialRotaryAC10Or20WeaponIds).toEqual([]);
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
