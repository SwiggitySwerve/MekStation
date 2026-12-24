import type { IWeapon } from '@/simulation/ai/types';
/**
 * Tests for weaponAttackBuilder — ensures producers can no longer silently
 * default to Medium-Laser stats when weapon data is missing, and that real
 * weapon values flow through end-to-end.
 */

import {
  expectJavaCatalogAddition,
  javaCatalogAdditions,
  javaCatalogAdditionById,
} from '@/__tests__/helpers/equipmentJavaAdditions.test-helpers';
import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import { GameSide, RangeBracket } from '@/types/gameplay';
import { FiringArc } from '@/types/gameplay';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { isMissileWeapon } from '@/utils/gameplay/specialWeaponMechanics/missileMechanics';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  calculateToHit,
} from '@/utils/gameplay/toHit';
import {
  buildWeaponAttack,
  buildWeaponAttacks,
  resolveWeaponFireMode,
} from '@/utils/gameplay/weaponAttackBuilder';
import { logger } from '@/utils/logger';

const mediumLaser: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
};

const ac20: IWeapon = {
  id: 'ac20-1',
  name: 'AC/20',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 20,
  heat: 7,
  minRange: 0,
  ammoPerTon: 5,
  destroyed: false,
};

const lrm10: IWeapon = {
  id: 'lrm10-1',
  name: 'LRM 10',
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
  damage: 10,
  heat: 4,
  minRange: 6,
  ammoPerTon: 12,
  destroyed: false,
};

describe('buildWeaponAttack', () => {
  it('returns real weapon stats when the weapon is found', () => {
    const result = buildWeaponAttack('ml-1', [mediumLaser]);
    expect(result).not.toBeNull();
    expect(result?.damage).toBe(5);
    expect(result?.heat).toBe(3);
    expect(result?.shortRange).toBe(3);
    expect(result?.mediumRange).toBe(6);
    expect(result?.longRange).toBe(9);
    expect(result?.weaponId).toBe('ml-1');
    expect(result?.weaponName).toBe('Medium Laser');
  });

  it('returns AC/20 real damage + heat (no more ?? 5 / ?? 3 fallback)', () => {
    const result = buildWeaponAttack('ac20-1', [ac20]);
    expect(result?.damage).toBe(20);
    expect(result?.heat).toBe(7);
  });

  it('preserves represented extreme range for engine range checks', () => {
    const result = buildWeaponAttack('er-ac-1', [
      {
        ...ac20,
        id: 'er-ac-1',
        name: 'Extended AC',
        longRange: 6,
        extremeRange: 9,
      },
    ]);
    expect(result?.longRange).toBe(6);
    expect(result?.extremeRange).toBe(9);
  });

  it('preserves mounted firing arc for engine arc checks', () => {
    const result = buildWeaponAttack('rear-ml-1', [
      {
        ...mediumLaser,
        id: 'rear-ml-1',
        mountingArc: FiringArc.Rear,
      },
    ]);
    expect(result?.mountingArc).toBe(FiringArc.Rear);
  });

  it('preserves represented multi-arc mounts for engine arc checks', () => {
    const result = buildWeaponAttack('sponson-ml-1', [
      {
        ...mediumLaser,
        id: 'sponson-ml-1',
        mountingArcs: [FiringArc.Front, FiringArc.Left],
      },
    ]);
    expect(result?.mountingArcs).toEqual([FiringArc.Front, FiringArc.Left]);
  });

  it('preserves represented mount location for hull-down attacker gates', () => {
    const result = buildWeaponAttack('leg-ml-1', [
      {
        ...mediumLaser,
        id: 'leg-ml-1',
        location: 'left_leg',
      },
    ]);

    expect(result?.location).toBe('left_leg');
  });

  it('preserves vehicle mount metadata for vehicle to-hit modifiers', () => {
    const result = buildWeaponAttack('chin-ml-1', [
      {
        ...mediumLaser,
        id: 'chin-ml-1',
        vehicleMountLocation: VehicleLocation.TURRET,
        vehicleIsTurretMounted: true,
      },
    ]);
    expect(result?.vehicleMountLocation).toBe(VehicleLocation.TURRET);
    expect(result?.vehicleIsTurretMounted).toBe(true);
  });

  it('returns null + warns when the weapon id is not on the unit', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation();
    const result = buildWeaponAttack('nonexistent', [mediumLaser], 'unit-1');
    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Weapon "nonexistent" not found'),
    );
    warnSpy.mockRestore();
  });

  it('returns null + warns when the weapon is destroyed', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation();
    const destroyed = { ...mediumLaser, destroyed: true };
    const result = buildWeaponAttack('ml-1', [destroyed], 'unit-1');
    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('is destroyed'),
    );
    warnSpy.mockRestore();
  });

  it('infers ENERGY category for energy weapons (ammoPerTon = -1)', () => {
    expect(buildWeaponAttack('ml-1', [mediumLaser])?.category).toBe(
      WeaponCategory.ENERGY,
    );
  });

  it('infers BALLISTIC category for autocannons', () => {
    expect(buildWeaponAttack('ac20-1', [ac20])?.category).toBe(
      WeaponCategory.BALLISTIC,
    );
  });

  it('infers MISSILE category for LRM/SRM', () => {
    expect(buildWeaponAttack('lrm10-1', [lrm10])?.category).toBe(
      WeaponCategory.MISSILE,
    );
  });

  it('defaults unresolved fire mode to Direct', () => {
    expect(buildWeaponAttack('lrm10-1', [lrm10])?.mode).toBe('Direct');
  });

  it('preserves requested Indirect mode for indirect-capable weapons', () => {
    expect(
      buildWeaponAttack('lrm10-1', [lrm10], 'unit-1', {
        'lrm10-1': 'Indirect',
      })?.mode,
    ).toBe('Indirect');
  });

  it('falls back to Direct when Indirect is requested for a non-eligible weapon', () => {
    expect(
      buildWeaponAttack('ac20-1', [ac20], 'unit-1', {
        'ac20-1': 'Indirect',
      })?.mode,
    ).toBe('Direct');
  });
});

describe('resolveWeaponFireMode', () => {
  it('resolves eligible indirect mode requests', () => {
    expect(resolveWeaponFireMode('lrm-15-1', 'Indirect')).toBe('Indirect');
  });

  it('normalizes missing and explicit direct modes to Direct', () => {
    expect(resolveWeaponFireMode('lrm-15-1')).toBe('Direct');
    expect(resolveWeaponFireMode('lrm-15-1', 'Direct')).toBe('Direct');
  });

  it('normalizes corrupt non-eligible indirect requests to Direct', () => {
    expect(resolveWeaponFireMode('ac-20-1', 'Indirect')).toBe('Direct');
  });
});

describe('buildWeaponAttacks', () => {
  it('builds all attacks for valid weapon ids in order', () => {
    const results = buildWeaponAttacks(['ml-1', 'ac20-1'], [mediumLaser, ac20]);
    expect(results).toHaveLength(2);
    expect(results[0].weaponId).toBe('ml-1');
    expect(results[1].weaponId).toBe('ac20-1');
  });

  it('filters out weapons that cannot be resolved', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation();
    const results = buildWeaponAttacks(
      ['ml-1', 'bogus', 'ac20-1'],
      [mediumLaser, ac20],
    );
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.weaponId)).toEqual(['ml-1', 'ac20-1']);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('preserves real damage + heat for every resolved weapon', () => {
    // Per wire-real-weapon-data smoke test: 1 PPC + 2 Medium Lasers.
    // damage should be [10, 5, 5], NOT [5, 5, 5]; heat should be [10, 3, 3].
    const ppc: IWeapon = {
      id: 'ppc-1',
      name: 'PPC',
      shortRange: 6,
      mediumRange: 12,
      longRange: 18,
      damage: 10,
      heat: 10,
      minRange: 3,
      ammoPerTon: -1,
      destroyed: false,
    };
    const ml2: IWeapon = { ...mediumLaser, id: 'ml-2' };
    const results = buildWeaponAttacks(
      ['ppc-1', 'ml-1', 'ml-2'],
      [ppc, mediumLaser, ml2],
    );
    expect(results.map((r) => r.damage)).toEqual([10, 5, 5]);
    expect(results.map((r) => r.heat)).toEqual([10, 3, 3]);
    const totalHeat = results.reduce((sum, r) => sum + r.heat, 0);
    expect(totalHeat).toBe(16); // was 3*3=9 under the old weapons.length*3 bug
  });
});

// These are catalog inputs, not a copied category rule. The fixed native-name
// cases below also challenge the boundary independently of catalog filtering.
const unknownCapacityMissiles = [
  ...new Set(
    WEAPON_CATALOG_FILES.flatMap((file) =>
      (file.items ?? []).flatMap((item) =>
        typeof item.id === 'string' ? [item.id] : [],
      ),
    ),
  ),
].flatMap((id) => {
  const data = getWeaponData(id);
  return data?.ammoPerTon === -1 && isMissileWeapon(data.name)
    ? [{ id, data }]
    : [];
});

describe('missile classification reaches the existing specialist to-hit rule', () => {
  it('covers the captured unknown-capacity catalog set', () => {
    // Every newly counted weapon is checked against its pinned Java registry facts.
    const added = javaCatalogAdditions.filter(
      (row) =>
        row.kind === 'weapons' && isMissileWeapon(String(row.values.name)),
    );
    for (const { id } of unknownCapacityMissiles.filter((row) =>
      javaCatalogAdditionById.has(row.id),
    )) {
      expectJavaCatalogAddition(
        WEAPON_CATALOG_FILES.flatMap((file) => file.items ?? []).find(
          (item) => item.id === id,
        ),
      );
    }
    expect(
      unknownCapacityMissiles
        .filter((row) => javaCatalogAdditionById.has(row.id))
        .map((row) => row.id)
        .sort(),
    ).toEqual(added.map((row) => String(row.values.id)).sort());
    const torpedoes = unknownCapacityMissiles.filter(
      ({ id, data }) =>
        /^[LS]RT \d/.test(data.name) && !javaCatalogAdditionById.has(id),
    );
    // Sweep batch 5 gave clan-srm-1/3/5 their Java ammoPerTon (AmmoType.java:9910).
    expect(unknownCapacityMissiles).toHaveLength(
      70 + added.length + torpedoes.length,
    );
    expect(torpedoes).toHaveLength(43);
    expect(unknownCapacityMissiles.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['balrm1os', 'lrm10-ios']),
    );
  });

  it.each(unknownCapacityMissiles)(
    'passes $id as missile through attack hydration and final to-hit',
    ({ id, data }) => {
      const weapon: IWeapon = { ...data, id: id + '-1' };
      const before = JSON.stringify(weapon);
      const attack = buildWeaponAttack(weapon.id, [weapon]);
      if (!attack) throw new Error('Catalog weapon missing from attack');
      expect(attack.category).toBe(WeaponCategory.MISSILE);
      // MRMs are harder to hit with, prototype Streaks easier.
      const own = /^(?:ba)?mrm/.test(id)
        ? 1
        : /streaksrm\dprototype/.test(id)
          ? -1
          : 0;
      const targetUnit = createMinimalUnitState('target', GameSide.Opponent, {
        q: 1,
        r: 0,
      });
      const target = buildWeaponAttackTargetToHitState(targetUnit, false);
      for (const [designation, modifier] of [
        ['missile', -1],
        ['energy', 1],
        ['ballistic', 1],
      ] as const) {
        const unit = {
          ...createMinimalUnitState('attacker', GameSide.Player, {
            q: 0,
            r: 0,
          }),
          abilities: ['specialist'],
          designatedWeaponCategory: designation,
        };
        const unitBefore = JSON.stringify(unit);
        const attacker = buildWeaponAttackAttackerToHitState(unit, 4, {
          id: attack.weaponId,
          name: attack.weaponName,
          category: attack.category,
        });
        const result = calculateToHit({
          attacker,
          target,
          rangeBracket: RangeBracket.Short,
          range: 1,
        });
        expect(
          result.modifiers.find((value) => value.name === 'Gunnery Specialist')
            ?.value,
        ).toBe(modifier);
        expect(result.finalToHit).toBe(4 + own + modifier);
        const ordinary = calculateToHit({
          attacker: { ...attacker, abilities: [] },
          target,
          rangeBracket: RangeBracket.Short,
          range: 1,
        });
        expect(ordinary.finalToHit).toBe(4 + own);
        expect(JSON.stringify(unit)).toBe(unitBefore);
      }
      expect(JSON.stringify(weapon)).toBe(before);
    },
  );

  it.each([
    'LRM 16',
    'SRM 3 (ProtoMech)',
    'MML 3',
    'MRM 10',
    'ATM 9',
    'Streak SRM 6',
  ])('keeps %s a missile independently of capacity metadata', (name) => {
    for (const ammoPerTon of [-1, 0, NaN, -Infinity, 12]) {
      const weapon = { ...lrm10, name, ammoPerTon };
      expect(buildWeaponAttack(weapon.id, [weapon])?.category).toBe(
        WeaponCategory.MISSILE,
      );
    }
  });
});
