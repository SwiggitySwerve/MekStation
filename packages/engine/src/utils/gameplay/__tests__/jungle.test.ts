/**
 * Jungle hexes, levels 1 light, 2 heavy and 3 ultra heavy. MegaMek 48fcb2f64a1b;
 * each block names its source.
 */
import type {
  IUnitGameState,
  ITerrainFeature,
  MovementTravelMode,
} from '@/types/gameplay';

import { readShotCover } from '@/lib/battle-session/planning/shotCover';
import { MovementType, TerrainType } from '@/types/gameplay';

import type { IMovementCostContext } from '../movement/costContext';

import { ejectionTargetNumber } from '../ejection';
import { ignitionModifier, isIgnitable } from '../hexFire';
import { damagedWoodsTerrain, hexTargetKinds } from '../hexTarget';
import { isPlatoonInOpen } from '../infantry/platoonDamage';
import { calculateLOS } from '../lineOfSight';
import { getMovementStepCostBreakdown } from '../movement/calculations';
import {
  terrainPilotingModifier,
  vehicleTerrainModifier,
} from '../movement/terrainFeatureQueries';
import { createGridFromHexTerrain } from '../sessionTerrain';
import { calculateTerrainMasterDefensiveToHitModifier } from '../spaModifiers/abilityModifiers';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '../terrainEncoding';
import {
  calculateEnhancedImagingTerrainModifier,
  calculateTargetTerrainModifier,
} from '../toHit/environmentModifiers';
import { lowestAltitude } from '../vehicleAltitude';

const { Jungle, Road, Rough } = TerrainType;
const jungle = (level: number): ITerrainFeature => ({ type: Jungle, level });
const HEX = { q: 1, r: 0 };
const boardWith = (...features: ITerrainFeature[]) =>
  createGridFromHexTerrain(3, [{ coordinate: HEX, elevation: 0, features }]);
const step = (
  features: ITerrainFeature[],
  motive: MovementTravelMode,
  context: IMovementCostContext = {},
) =>
  getMovementStepCostBreakdown(
    boardWith(...features),
    HEX,
    motive,
    { q: 0, r: 0 },
    context,
  );

describe('moving through jungle', () => {
  // Terrain.java:475-505
  it.each([
    [1, 3],
    [2, 4],
  ])('costs a walker level %i plus 2 in all', (level, mp) => {
    expect(step([jungle(level)], 'walk').mpCost).toBe(mp);
    expect(
      step([jungle(level)], 'walk', { pilotAbilities: ['tm_forest_ranger'] })
        .mpCost,
    ).toBe(mp - 1);
  });

  it('costs nothing on a road through it', () => {
    expect(
      step([jungle(3), { type: Road, level: 1 }], 'walk', {}),
    ).toMatchObject({ mpCost: 1 });
  });

  // Mek.java:5108, ProtoMek.java:1146; platoons walk anywhere.
  it('keeps walkers and jumpers, but no platoon, out of ultra heavy jungle', () => {
    const reason = 'Ultra heavy jungle keeps walking units out';
    expect(step([jungle(3)], 'walk').blockedReason).toBe(reason);
    expect(step([jungle(3)], 'jump').blockedReason).toBe(reason);
    expect(step([jungle(2)], 'jump').blockedReason).toBeUndefined();
    expect(
      step([jungle(3)], 'walk', { movementTerrainProfile: 'infantry' })
        .blockedReason,
    ).toBeUndefined();
  });

  // Tank.java:843-973, ConvInfantry.java:1897-1925
  it.each(['tracked', 'wheeled', 'hover'] as const)(
    'keeps %s vehicles and platoons out',
    (motive) => {
      expect(step([jungle(1)], motive).blockedReason).toBe(
        `Jungle keeps ${motive} vehicles out`,
      );
      expect(
        step([jungle(1)], motive, {
          pavementRoadBonusProfile: 'tacops_infantry',
        }).blockedReason,
      ).toBe('Terrain blocks mechanized infantry');
      expect(
        step([jungle(1)], motive, {
          pilotAbilities: ['cross_country'],
          vehicleTerrain: { motive },
        }),
      ).toMatchObject({ mpCost: 5 });
    },
  );

  it('keeps a WiGE out, and a scout bike', () => {
    expect(
      step([jungle(1)], 'wige', { vehicleTerrain: { motive: 'wige' } })
        .blockedReason,
    ).toBe('Jungle keeps WiGE vehicles out');
    expect(
      step([jungle(1)], 'hover', {
        vehicleTerrain: { motive: 'hover', scoutBike: true },
      }).blockedReason,
    ).toBe('Jungle keeps hover vehicles out');
  });

  // Entity.java:3037-3083: a flyer stays above the trees.
  it('keeps a flying unit above the trees', () => {
    expect(lowestAltitude([jungle(1)], 5)).toBe(3);
    expect(lowestAltitude([jungle(3)], 5)).toBe(4);
  });
});

describe('piloting in jungle', () => {
  // Terrain.java:310-322, Entity.java:13600
  it('adds its level, and 1 less for a Forest Ranger', () => {
    expect(
      [1, 2, 3].map((l) => terrainPilotingModifier([jungle(l)], [])),
    ).toEqual([1, 2, 3]);
    expect(terrainPilotingModifier([jungle(2)], ['tm_forest_ranger'])).toBe(1);
    expect(vehicleTerrainModifier([jungle(1)], true, undefined)).toBe(1);
  });

  // TWGameManager.java:30636
  it('makes a landing after an ejection harder than woods do', () => {
    const pilot = {
      piloting: 5,
      pilotConscious: true,
      position: { q: 1, r: 1 },
      facing: 0,
      structure: {},
    } as unknown as IUnitGameState;
    const target = (level: number) =>
      ejectionTargetNumber(pilot, {
        grid: createGridFromHexTerrain(3, [
          {
            coordinate: { q: 1, r: 2 },
            elevation: 0,
            features: [jungle(level)],
          },
        ]),
        conditions: undefined,
        reason: 'player_declared',
      });
    expect([1, 2, 3].map(target)).toEqual([8, 10, 12]);
  });
});

describe('shooting through and into jungle', () => {
  const line = (...levels: number[]) =>
    calculateLOS(
      { q: -3, r: 0 },
      { q: 3, r: 0 },
      createGridFromHexTerrain(
        3,
        levels.map((level, index) => ({
          coordinate: { q: index - 1, r: 0 },
          elevation: 0,
          features: [jungle(level)],
        })),
      ),
    );

  // LosEffects.java:1644-1680, 1059-1080
  it('hides like woods, and ultra heavy jungle alone blocks', () => {
    expect(line(2).hasLOS).toBe(true);
    expect(
      line(1, 1).interveningTerrainEffects.map(({ modifier }) => modifier),
    ).toEqual([1, 1]);
    expect(line(2, 1).hasLOS).toBe(false);
    expect(line(3).hasLOS).toBe(false);
  });

  // Compute.java:3238-3275
  it('covers its target by its level', () => {
    const described = [1, 2, 3].map((level) =>
      calculateTargetTerrainModifier([jungle(level)]),
    );
    expect(described.map((each) => each?.value)).toEqual([1, 2, 3]);
    expect(described.map((each) => each?.description)).toEqual([
      'Target in light jungle: +1',
      'Target in heavy jungle: +2',
      'Target in ultra heavy jungle: +3',
    ]);
  });

  it('is named on the shot', () => {
    const modifier = calculateTargetTerrainModifier([jungle(3)]);
    expect(readShotCover(undefined, modifier ? [modifier] : [])).toMatchObject({
      terrain: [{ label: 'Ultra heavy jungle', value: 3 }],
    });
  });

  it('gives enhanced imaging all but 1 of it back', () => {
    const relief = (level: number) =>
      calculateEnhancedImagingTerrainModifier({
        abilities: ['ei_implant'],
        targetTerrain: [jungle(level)],
        interveningEffects: [{ terrain: Jungle, modifier: 2 }],
      })?.value;
    expect([1, 2, 3].map(relief)).toEqual([-1, -2, -3]);
  });

  // ComputeAbilityMods.java:267-271, Hex.java:558
  it('helps a walking Forest Ranger', () => {
    expect(
      calculateTerrainMasterDefensiveToHitModifier(
        ['tm_forest_ranger'],
        MovementType.Walk,
        [jungle(1)],
      )?.value,
    ).toBe(1);
  });

  // ServerHelper.java:97-122
  it('shelters a platoon', () => {
    expect(isPlatoonInOpen({ terrainTypes: [Jungle], abilities: [] })).toBe(
      false,
    );
  });
});

describe('burning and clearing jungle', () => {
  // Terrain.java:606-613, TWGameManager.java:11980-11998
  it('lights 1 harder than woods', () => {
    expect(isIgnitable([jungle(1)])).toBe(true);
    expect(ignitionModifier([jungle(2)], undefined)).toBe(1);
  });

  // Terrains.java:599-606, TWGameManager.java:12117-12150
  it.each([
    [3, 39, { type: Jungle, level: 3, terrainFactor: 91 }],
    [3, 40, { type: Jungle, level: 2, terrainFactor: 90 }],
    [3, 80, { type: Jungle, level: 1, terrainFactor: 50 }],
    [2, 49, { type: Jungle, level: 2, terrainFactor: 51 }],
    [2, 50, { type: Jungle, level: 1, terrainFactor: 50 }],
    [2, 100, { type: Rough, level: 1 }],
    [1, 59, { type: Jungle, level: 1, terrainFactor: 1 }],
    [1, 60, { type: Rough, level: 1 }],
  ])('level %i after %i damage', (level, damage, left) => {
    const terrain = terrainStringFromFeatures([jungle(level)]);
    expect(
      hexTargetKinds(
        { coord: HEX, occupantId: null, terrain, elevation: 0 },
        [],
      ),
    ).toEqual(['woods']);
    expect(
      terrainFeaturesFromString(damagedWoodsTerrain(terrain, damage) ?? ''),
    ).toEqual([left]);
  });
});
