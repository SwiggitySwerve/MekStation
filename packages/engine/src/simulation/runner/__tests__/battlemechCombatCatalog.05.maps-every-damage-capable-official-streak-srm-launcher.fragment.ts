import type { ICatalogWeaponStats } from './battlemechCombatCatalog.test-helpers';

import {
  EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS,
  EXPECTED_STREAK_WEAPON_FAMILY_IDS,
  familyItems,
  ids,
  resolveSpecialProjectileHit,
  selectWeaponMode,
  shouldSpendAmmoAndHeatOnMiss,
  toAIWeapon,
  weaponLookup,
  zeroDamageClassification,
} from './battlemechCombatCatalog.test-helpers';

it('maps every damage-capable official Streak SRM launcher to runner all-or-none semantics', () => {
  const failures: string[] = [];

  for (const weaponId of EXPECTED_STREAK_WEAPON_FAMILY_IDS['damage-capable']) {
    const catalogWeapon = weaponLookup(weaponId);
    if (!catalogWeapon) {
      failures.push(`${weaponId}: missing from combat weapon lookup`);
      continue;
    }

    const aiWeapon = toAIWeapon(catalogWeapon, 0);
    const resolved = resolveSpecialProjectileHit({
      baseWeapon: aiWeapon,
      shotWeapon: aiWeapon,
      selectedMode: undefined,
      d6Roller: () => 6,
    });

    if (shouldSpendAmmoAndHeatOnMiss(aiWeapon)) {
      failures.push(`${weaponId}: failed lock would spend ammo or heat`);
    }
    if (aiWeapon.damage <= 0) {
      failures.push(`${weaponId}: damage-capable Streak mapped to zero`);
    }
    if (
      resolved.projectileCount === undefined ||
      resolved.projectileCount <= 0
    ) {
      failures.push(`${weaponId}: runner could not derive rack size`);
    }
  }

  expect(failures).toEqual([]);
});

// Every Streak launcher now carries pinned per-missile damage, so the data-gap
// bucket is empty; this keeps any Streak record that regresses to zero visible.
it('keeps any zero-damage Streak variant visible as a catalog data gap', () => {
  const zeroDamageStreakLaunchers = familyItems(/\bStreak\b/i).filter(
    (item) => item.damage === 0,
  );

  expect(ids(zeroDamageStreakLaunchers)).toEqual(
    EXPECTED_STREAK_WEAPON_FAMILY_IDS['zero-damage-data-gap'],
  );
  expect(
    zeroDamageStreakLaunchers.map((item) => zeroDamageClassification(item)),
  ).toEqual(
    Array.from(
      {
        length:
          EXPECTED_STREAK_WEAPON_FAMILY_IDS['zero-damage-data-gap'].length,
      },
      () => 'nonstandard-data-gap',
    ),
  );
});

it('maps official ordinary AC, UAC, RAC, LB-X, and MML catalog weapons into AI firing modes', () => {
  const multiModeFamilies = [
    {
      ids: ['ac-2', 'ac-5', 'ac-10', 'ac-20'],
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modeIds: ['single', 'rapid-fire'],
    },
    {
      ids: EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS['ultra-ac'],
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modeIds: ['single', 'double'],
    },
    {
      ids: EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS['rotary-ac'],
      kind: 'rate-of-fire',
      defaultModeId: 'rof-1',
      modeIds: ['rof-1', 'rof-2', 'rof-3', 'rof-4', 'rof-5', 'rof-6'],
    },
    {
      ids: EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS['lb-x-ac'],
      kind: 'cluster-slug',
      defaultModeId: 'slug',
      modeIds: ['slug', 'cluster'],
    },
    {
      ids: EXPECTED_MULTI_MODE_SPECIAL_WEAPON_FAMILY_IDS.mml,
      kind: 'ammo-mode',
      defaultModeId: 'srm',
      modeIds: ['srm', 'lrm'],
    },
  ] as const;

  for (const family of multiModeFamilies) {
    for (const weaponId of family.ids) {
      const catalogWeapon = weaponLookup(weaponId);
      expect(catalogWeapon).not.toBeNull();
      if (!catalogWeapon) continue;

      const aiWeapon = toAIWeapon(catalogWeapon, 0);
      expect(aiWeapon.firingModes?.kind).toBe(family.kind);
      expect(aiWeapon.firingModes?.defaultModeId).toBe(family.defaultModeId);
      expect(aiWeapon.firingModes?.modes.map((mode) => mode.id)).toEqual(
        family.modeIds,
      );
    }
  }
});

it('authors ordinary AC catalog rows with represented TacOps rapid-fire modes', () => {
  for (const weaponId of ['ac-2', 'ac-5', 'ac-10', 'ac-20']) {
    const catalogWeapon = weaponLookup(weaponId);
    expect(catalogWeapon).not.toBeNull();
    if (!catalogWeapon) continue;

    const aiWeapon = toAIWeapon(catalogWeapon, 0);
    expect(aiWeapon.firingModes).toMatchObject({
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modes: [
        {
          id: 'single',
          damage: aiWeapon.damage,
          heat: aiWeapon.heat,
          shotsPerTurn: 1,
        },
        {
          id: 'rapid-fire',
          damage: aiWeapon.damage * 2,
          heat: aiWeapon.heat * 2,
          shotsPerTurn: 2,
        },
      ],
    });
  }
});

it('lets hydrated special-mode weapons participate in AI mode selection', () => {
  const uac = toAIWeapon(weaponLookup('uac-5') as ICatalogWeaponStats, 0);
  const rac = toAIWeapon(weaponLookup('rac-5') as ICatalogWeaponStats, 0);
  const lbx = toAIWeapon(weaponLookup('lb-10-x-ac') as ICatalogWeaponStats, 0);
  const mml = toAIWeapon(weaponLookup('mml-9') as ICatalogWeaponStats, 0);

  expect(
    selectWeaponMode(
      uac,
      {
        distance: 5,
        heatHeadroom: 99,
        ammoTurnsRemaining: 40,
      },
      true,
    ),
  ).toMatchObject({
    modeId: 'double',
    // Two 5-point shots land 51/36 hits on average.
    effectiveDamage: expect.closeTo((5 * 51) / 36, 10),
    effectiveHeat: 2,
    effectiveShots: 2,
  });

  expect(
    selectWeaponMode(
      rac,
      {
        distance: 5,
        heatHeadroom: 99,
        ammoTurnsRemaining: 60,
      },
      true,
    ),
  ).toMatchObject({
    modeId: 'rof-6',
    // Six 5-point shots land 4 hits on average.
    effectiveDamage: expect.closeTo(20, 10),
    effectiveHeat: 6,
    effectiveShots: 6,
  });

  expect(
    selectWeaponMode(
      lbx,
      {
        distance: 5,
        heatHeadroom: 99,
        ammoTurnsRemaining: 20,
        targetEvading: true,
      },
      true,
    ).modeId,
  ).toBe('cluster');

  expect(
    selectWeaponMode(
      mml,
      {
        distance: 2,
        heatHeadroom: 99,
        ammoTurnsRemaining: 20,
      },
      true,
    ),
  ).toMatchObject({
    modeId: 'srm',
    effectiveDamage: 18,
    effectiveHeat: 5,
    effectiveShots: 1,
  });

  expect(
    selectWeaponMode(
      mml,
      {
        distance: 5,
        heatHeadroom: 99,
        ammoTurnsRemaining: 20,
      },
      true,
    ),
  ).toMatchObject({
    modeId: 'lrm',
    effectiveDamage: 9,
    effectiveHeat: 5,
    effectiveShots: 1,
  });
});
