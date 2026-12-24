/**
 * What implants, prosthetics and beasts add to a platoon: damage and to-hit in
 * its own hex, MP and terrain on the move (MegaMek 48fcb2f64).
 */
import { describe, expect, it } from '@jest/globals';

import { catalogUnit } from '@/engine/adapters/__tests__/catalogTurnUnit.test-support';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { adaptInfantryConstruction } from '@/engine/adapters/CompendiumAdapter.smallUnits';
import { MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';

import { movementCostContextForCapability } from '../../movement/costContext';
import {
  infantryEntryBlockedReason,
  infantryFeatureCost,
} from '../../movement/infantryTerrain';
import { terrainFeatureMovementCost } from '../../movement/movementStepCost';
import { resolveRuntimeMovementCapability } from '../../movement/runtimeCapability';
import {
  averageSmallUnitDamage,
  smallUnitDamageGroups,
} from '../../smallUnitFire';
import { calculateSensoryImplantModifier } from '../../spaModifiers/abilityModifiers';
import { calculateInfantryTargetModifiers } from '../../spaModifiers/infantryAbilityModifiers';
import { sameHexInfantryModifiers } from '../ranged';

const ZOMBIE = 'infantry/manei-domini-attack-squad-tau-zombie.json';
const ELEPHANT = 'infantry/beast-infantry-elephant-auto-rifle-mg.json';
const LEG = 'infantry/clan-foot-infantry-ad-hoc-point.json';

/** Every die shows 3, so 2d6 is 6. */
const threes = () => 3;

function platoon(abilities: readonly string[] = [], troopers = 21) {
  return {
    abilities,
    combatState: {
      kind: 'platoon' as const,
      state: {
        survivingTroopers: troopers,
        damageDivisor: 1,
        mechanized: false,
      },
    },
  } as never;
}

/** Damage of one hit by a line that does 1 per trooper, at `distance`. */
function damage(
  abilities: readonly string[],
  facts: Record<string, number>,
  { distance = 0, onPlatoon = false } = {},
): number {
  const groups = smallUnitDamageGroups({
    attacker: platoon(abilities),
    target: onPlatoon ? platoon() : {},
    facts: { carriedBy: 'platoon', damagePerTrooper: 1, ...facts },
    weapon: { id: 'rifle', name: 'Rifle', damage: 21 },
    shotsFired: 1,
    clusterRound: false,
    distance,
    d6Roller: threes,
  });
  return (groups ?? []).reduce((sum, group) => sum + group, 0);
}

describe('fire in the own hex', () => {
  // 2d6 = 6 on the 21 column hits 13 troopers.
  it('adds TSM and tail damage per trooper only at range 0', () => {
    expect(damage([], {})).toBe(13);
    expect(damage(['tsm_implant'], {})).toBe(15);
    expect(damage(['tsm_implant', 'pl_tail'], {})).toBe(18);
    expect(damage(['tsm_implant', 'pl_tail'], {}, { distance: 1 })).toBe(13);
  });

  it('adds prosthetics only with the ability, some against infantry only', () => {
    const facts = { prostheticDamage: 0.2, prostheticAntiInfantryDamage: 0.2 };
    expect(damage([], facts)).toBe(13);
    expect(damage(['pl_enhanced'], facts)).toBe(16);
    expect(damage(['pl_ienhanced'], facts, { onPlatoon: true })).toBe(18);
  });

  it('adds extraneous limbs only with their own ability', () => {
    const { equipment } = adaptInfantryConstruction({
      ...catalogUnit(LEG),
      augmentations: ['pl_extra_limbs'],
      // Two blades on one pair, two lasers on the other (IO p.84).
      prostheticEnhancements: {
        extraneousPair1: 'BLADE',
        extraneousPair2: 'LASER',
      },
      prostheticEnhancementCounts: { extraneousPair1: 2, extraneousPair2: 2 },
    });
    const { extraLimbDamage, extraLimbAntiInfantryDamage, prostheticToHit } =
      equipment[0]?.fire ?? {};
    expect(extraLimbDamage).toBeCloseTo(0.22, 10);
    expect(extraLimbAntiInfantryDamage).toBeCloseTo(0.04, 10);
    expect(prostheticToHit).toBe(2);

    const facts = { extraLimbDamage: 0.2, extraLimbAntiInfantryDamage: 0.2 };
    // Enhanced limbs are a different implant and unlock none of this.
    expect(damage(['pl_enhanced'], facts)).toBe(13);
    expect(damage(['pl_extra_limbs'], facts)).toBe(16);
    expect(damage(['pl_extra_limbs'], facts, { onPlatoon: true })).toBe(18);
    expect(damage(['pl_extra_limbs'], facts, { distance: 1 })).toBe(13);
  });

  it("adds a beast's damage, or its burst dice against infantry", () => {
    const facts = { mountDamage: 4, mountBurstDice: 2 };
    expect(damage([], facts)).toBe(17);
    expect(damage([], facts, { onPlatoon: true })).toBe(19);
    expect(damage([], facts, { distance: 1 })).toBe(13);
  });

  it('counts it in the average the computer and the preview use', () => {
    const shot = {
      attacker: platoon(['tsm_implant']),
      target: {},
      facts: { carriedBy: 'platoon' as const, damagePerTrooper: 1 },
      weapon: { id: 'rifle', name: 'Rifle', damage: 21 },
      shotsFired: 1,
      clusterRound: false,
      distance: 0,
    };
    expect(averageSmallUnitDamage(shot)).toBeGreaterThan(
      averageSmallUnitDamage({ ...shot, distance: 1 }) as number,
    );
  });

  it('records the catalog prosthetics, implants and beast', () => {
    const zombie = adaptInfantryConstruction(catalogUnit(ZOMBIE));
    expect(zombie.equipment[0]?.fire.prostheticDamage).toBeCloseTo(0.02, 10);
    expect(zombie.abilities).toEqual(
      expect.arrayContaining([
        'tsm_implant',
        'pl_ienhanced',
        'cyber_imp_laser',
      ]),
    );

    const elephant = adaptInfantryConstruction(catalogUnit(ELEPHANT));
    expect(elephant.equipment[0]?.fire).toMatchObject({
      mountDamage: 1,
      mountBurstDice: 1,
    });
  });
});

describe('to-hit', () => {
  const attacker = {
    combatStateKind: 'platoon',
    abilities: ['pl_tail', 'pl_enhanced'],
    prostheticToHit: 2,
  } as const;
  const rifle = { id: 'infantry-auto-rifle', name: 'Auto Rifle' };

  it('charges +2 each for prosthetic melee weapons and a tail at range 0', () => {
    const modifiers = sameHexInfantryModifiers(attacker, rifle) ?? [];
    expect(
      modifiers.filter(({ name }) => name.startsWith('Prosthetic')),
    ).toMatchObject([{ value: 2 }, { value: 2 }]);
  });

  it('gives a platoon -1 for a laser implant, and no one else', () => {
    const abilities = ['cyber_imp_laser'];
    expect(calculateSensoryImplantModifier(abilities, true)?.value).toBe(-1);
    expect(calculateSensoryImplantModifier(abilities, false)).toBeNull();
  });

  it('adds 1 against an urban guerrilla in town and against leg MASC', () => {
    const target = (type: TerrainType) => ({
      abilities: ['urban_guerrilla'],
      terrainFeatures: [{ type, level: 1 }],
    });
    expect(
      calculateInfantryTargetModifiers(target(TerrainType.Road)),
    ).toMatchObject([{ value: 1 }]);
    expect(
      calculateInfantryTargetModifiers(target(TerrainType.LightWoods)),
    ).toEqual([]);
    expect(calculateInfantryTargetModifiers({ legMasc: true })).toMatchObject([
      { value: 1 },
    ]);
  });
});

describe('movement', () => {
  const capability = (file: string) =>
    toMovementCapability(adaptUnitFromData(catalogUnit(file)));
  const moved = (file: string, abilities: readonly string[]) =>
    resolveRuntimeMovementCapability({ abilities } as never, capability(file));

  it('adds 1 MP each for Foot Cavalry and leg MASC to leg infantry', () => {
    expect(moved(LEG, [])?.walkMP).toBe(1);
    expect(moved(LEG, ['foot_cav'])?.walkMP).toBe(2);
    expect(moved(LEG, ['foot_cav', 'pl_masc'])).toMatchObject({
      walkMP: 3,
      runMP: 3,
    });
    expect(moved(ELEPHANT, ['foot_cav', 'pl_masc'])?.walkMP).toBe(2);
    const jump = 'infantry/anti-mech-jump-infantry-third-ueda-infantry.json';
    expect(moved(jump, ['foot_cav', 'pl_masc'])?.walkMP).toBe(2);
  });

  it('spares Foot Cavalry on legs 1 MP in woods', () => {
    const cost = (abilities: string[]) =>
      terrainFeatureMovementCost({
        terrainFeatures: [{ type: TerrainType.HeavyWoods, level: 1 }],
        movementType: 'walk',
        context: movementCostContextForCapability(
          MovementType.Walk,
          capability(LEG),
          { pilotAbilities: abilities },
        ),
      });
    expect(cost(['foot_cav'])).toBe(cost([]) - 1);
  });

  it('lets a beast wade as deep as it can and no deeper', () => {
    const blocked = (file: string, waterLevel: number) =>
      infantryEntryBlockedReason({
        movementType: 'walk',
        terrain: {
          terrainFeatures: [],
          hasPavementSurfaceFeature: false,
          hasSurfaceIce: false,
          waterLevel,
        },
        context: movementCostContextForCapability(
          MovementType.Walk,
          capability(file),
        ),
      });
    expect(blocked(ELEPHANT, 1)).toBeUndefined();
    expect(blocked(ELEPHANT, 2)).toBeDefined();
    expect(blocked(LEG, 1)).toBeDefined();
    expect(
      blocked('infantry/beast-infantry-horse-auto-rifle.json', 1),
    ).toBeDefined();
  });

  it('charges a very large beast 1 MP more for a building', () => {
    const cost = (file: string) =>
      infantryFeatureCost(
        { type: TerrainType.Building, level: 1 },
        'walk',
        movementCostContextForCapability(MovementType.Walk, capability(file)),
      );
    expect(cost(ELEPHANT)).toBe(1);
    expect(cost(LEG)).toBe(0);
  });
});
