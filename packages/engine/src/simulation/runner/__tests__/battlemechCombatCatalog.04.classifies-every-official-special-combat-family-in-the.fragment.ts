import { expectJavaCatalogAddition } from '@/__tests__/helpers/equipmentJavaAdditions.test-helpers';

import {
  EXPECTED_DESIGNATOR_DEFENSIVE_SPECIAL_FAMILY_IDS,
  EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS,
  EXPECTED_STREAK_WEAPON_FAMILY_IDS,
  electronicsItems,
  familyItems,
  ids,
  isAMS,
  isLBXAC,
  isNarc,
  isRotaryAC,
  isStreakSRM,
  isTAG,
  isUltraAC,
  itemText,
  miscellaneousItems,
  verifyStreakBehavior,
} from './battlemechCombatCatalog.test-helpers';

it('classifies every official special combat family in the catalog', () => {
  const ultraACs = familyItems(/\bUltra AC\b/i);
  const rotaryACs = familyItems(/\bRotary AC\b/i);
  const lbxACs = familyItems(/\bLB-X AC\b|\bLB \d+-X AC\b/i);
  const streakLaunchers = familyItems(/\bStreak\b/i);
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

  expect(ultraACs).toHaveLength(8);
  expect(rotaryACs).toHaveLength(4);
  expectJavaCatalogAddition(
    lbxACs.find((item) => item.id === 'battle-armor-lb-x-ac-registry'),
  );
  expect(lbxACs).toHaveLength(9);
  expect(streakLaunchers).toHaveLength(75);
  expect(mmlLaunchers).toHaveLength(4);
  expect(narcLaunchers).toHaveLength(15);
  expect(amsSystems).toHaveLength(4);
  expect(plasmaCannons).toHaveLength(1);
  expect(tagDesignators).toHaveLength(4);
  expect(artemisFcs).toHaveLength(3);
  expect({
    'lb-x-ac': ids(lbxACs),
    mml: ids(mmlLaunchers),
    'rotary-ac': ids(rotaryACs),
    'ultra-ac': ids(ultraACs),
  }).toEqual({
    ...EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS,
    'lb-x-ac': [
      ...EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS['lb-x-ac'],
      'battle-armor-lb-x-ac-registry',
    ].sort(),
  });
  expect({
    'damage-capable': ids(streakLaunchers.filter((item) => item.damage !== 0)),
    'zero-damage-data-gap': ids(
      streakLaunchers.filter((item) => item.damage === 0),
    ),
  }).toEqual(EXPECTED_STREAK_WEAPON_FAMILY_IDS);
  expect({
    ams: ids(amsSystems),
    artemis: ids(artemisFcs),
    narc: ids(narcLaunchers),
    'plasma-cannon': ids(plasmaCannons),
    tag: ids(tagDesignators),
  }).toEqual({
    ...EXPECTED_DESIGNATOR_DEFENSIVE_SPECIAL_FAMILY_IDS,
    'plasma-cannon': ['clan-plasma-cannon'],
  });

  expect(ids(ultraACs).every(isUltraAC)).toBe(true);
  expect(ids(rotaryACs).every(isRotaryAC)).toBe(true);
  expect(ids(lbxACs).every(isLBXAC)).toBe(true);
  expect(
    EXPECTED_STREAK_WEAPON_FAMILY_IDS['damage-capable'].every(isStreakSRM),
  ).toBe(true);
  expect(
    EXPECTED_STREAK_WEAPON_FAMILY_IDS['damage-capable'].every(
      verifyStreakBehavior,
    ),
  ).toBe(true);
  expect(ids(narcLaunchers).every(isNarc)).toBe(true);
  expect(ids(amsSystems).every(isAMS)).toBe(true);
  expect(ids(tagDesignators).every(isTAG)).toBe(true);
});
