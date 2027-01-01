/**
 * Damage of an attack on a conventional infantry platoon.
 */

import { RangeBracket } from '../../../../types/gameplay/HexGridInterfaces';
import { TerrainType } from '../../../../types/gameplay/TerrainTypeDefinitions';
import {
  isPlatoonInOpen,
  platoonCasualties,
  platoonDamagePoints,
} from '../platoonDamage';
import { InfantryDamageClass as Cls } from '../weaponDamageClass';

/** A die source that returns the given faces in order and fails when empty. */
function dice(...faces: number[]): () => number {
  const queue = [...faces];
  return () => {
    const face = queue.shift();
    if (face === undefined) throw new Error('die rolled more than expected');
    return face;
  };
}

interface ICase {
  readonly damage: number;
  readonly damageClass: Cls;
  readonly mechanized?: boolean;
  readonly infantry?: boolean;
  readonly burstMultiplier?: number;
  readonly rangeBracket?: RangeBracket;
  readonly faces?: readonly number[];
}

/** Run the table for one case. */
const points = (c: ICase): number =>
  platoonDamagePoints({
    damage: c.damage,
    damageClass: c.damageClass,
    mechanized: c.mechanized ?? false,
    attackerIsConventionalInfantry: c.infantry ?? false,
    burstMultiplier: c.burstMultiplier,
    rangeBracket: c.rangeBracket,
    d6Roller: dice(...(c.faces ?? [])),
  });

describe('platoonDamagePoints', () => {
  it.each<[string, ICase, number]>([
    ['direct fire, 1/10', { damage: 5, damageClass: Cls.DirectFire }, 1],
    ['direct fire AC/20', { damage: 20, damageClass: Cls.DirectFire }, 2],
    ['cluster ballistic', { damage: 10, damageClass: Cls.ClusterBallistic }, 2],
    [
      'cluster ballistic rounds up',
      { damage: 5, damageClass: Cls.ClusterBallistic },
      2,
    ],
    ['pulse', { damage: 6, damageClass: Cls.Pulse }, 3],
    ['cluster missile', { damage: 12, damageClass: Cls.ClusterMissile }, 3],
    [
      'half d6 rounds up',
      { damage: 1, damageClass: Cls.BurstHalfD6, faces: [3] },
      2,
    ],
    ['1d6', { damage: 1, damageClass: Cls.Burst1D6, faces: [4] }, 4],
    ['2d6', { damage: 2, damageClass: Cls.Burst2D6, faces: [4, 5] }, 9],
    ['3d6', { damage: 3, damageClass: Cls.Burst3D6, faces: [1, 2, 3] }, 6],
    ['4d6', { damage: 2, damageClass: Cls.Burst4D6, faces: [6, 6, 6, 6] }, 24],
    [
      '6d6',
      { damage: 4, damageClass: Cls.Burst6D6, faces: [1, 1, 1, 1, 1, 2] },
      7,
    ],
    [
      'linked guns multiply the dice',
      {
        damage: 2,
        damageClass: Cls.Burst1D6,
        burstMultiplier: 3,
        faces: [1, 2, 3],
      },
      6,
    ],
    [
      'variable speed pulse at short range',
      {
        damage: 9,
        damageClass: Cls.VariableSpeedPulse,
        rangeBracket: RangeBracket.Short,
      },
      4,
    ],
    [
      'variable speed pulse at medium range',
      {
        damage: 7,
        damageClass: Cls.VariableSpeedPulse,
        rangeBracket: RangeBracket.Medium,
      },
      3,
    ],
    [
      'variable speed pulse at long range',
      {
        damage: 5,
        damageClass: Cls.VariableSpeedPulse,
        rangeBracket: RangeBracket.Long,
      },
      2,
    ],
    [
      'plasma rifle adds 2d6 to its damage',
      { damage: 10, damageClass: Cls.PlasmaRifle, faces: [3, 4] },
      17,
    ],
    [
      'plasma cannon rolls 3d6',
      { damage: 0, damageClass: Cls.PlasmaCannon, faces: [2, 3, 4] },
      9,
    ],
    [
      'area effect skips the table',
      { damage: 20, damageClass: Cls.AreaEffect },
      20,
    ],
  ])('%s', (_label, input, expected) => {
    expect(points(input)).toBe(expected);
  });

  it.each<[string, ICase, number]>([
    [
      'doubles non-burst damage after rounding up',
      { damage: 5, damageClass: Cls.DirectFire },
      2,
    ],
    ['doubles missiles', { damage: 12, damageClass: Cls.ClusterMissile }, 6],
    [
      'halves burst damage, rounded down',
      { damage: 2, damageClass: Cls.Burst2D6, faces: [4, 5] },
      4,
    ],
    [
      'leaves plasma alone',
      { damage: 10, damageClass: Cls.PlasmaRifle, faces: [3, 4] },
      17,
    ],
  ])('against a mechanized platoon %s', (_label, input, expected) => {
    expect(points({ ...input, mechanized: true })).toBe(expected);
  });

  it('applies conventional infantry damage point for point, with no dice', () => {
    expect(
      points({
        damage: 7,
        damageClass: Cls.Burst2D6,
        infantry: true,
        mechanized: true,
      }),
    ).toBe(7);
  });
});

describe('isPlatoonInOpen', () => {
  const open = (terrainTypes: TerrainType[], abilities: string[] = []) =>
    isPlatoonInOpen({ terrainTypes, abilities });

  it.each([
    TerrainType.Clear,
    TerrainType.Pavement,
    TerrainType.Road,
    TerrainType.Water,
    TerrainType.PlantedField,
  ])('counts %s as open', (terrain) => {
    expect(open([terrain])).toBe(true);
  });

  it.each([
    TerrainType.LightWoods,
    TerrainType.HeavyWoods,
    TerrainType.Rough,
    TerrainType.Rubble,
    TerrainType.Swamp,
    TerrainType.Building,
    TerrainType.Trench,
  ])('counts %s as shelter', (terrain) => {
    expect(open([TerrainType.Clear, terrain])).toBe(false);
  });

  it('shelters an urban guerrilla on pavement or road only', () => {
    expect(open([TerrainType.Pavement], ['urban_guerrilla'])).toBe(false);
    expect(open([TerrainType.Road], ['urban_guerrilla'])).toBe(false);
    expect(open([TerrainType.Clear], ['urban_guerrilla'])).toBe(true);
  });
});

describe('platoonCasualties', () => {
  const lost = (
    value: number,
    inOpen = false,
    damageDivisor = 1,
    areaEffect = false,
  ) =>
    platoonCasualties({
      points: value,
      inOpen,
      damageDivisor,
      areaEffect,
      air: { unit: {}, d6Roller: () => 6 },
    });

  it('kills one trooper per point', () => {
    expect(lost(5)).toBe(5);
  });

  it('doubles in the open and for area effect', () => {
    expect(lost(5, true)).toBe(10);
    expect(lost(5, false, 1, true)).toBe(10);
    expect(lost(5, true, 1, true)).toBe(20);
  });

  it('divides last, rounding up', () => {
    expect(lost(5, false, 2)).toBe(3);
    expect(lost(5, true, 2)).toBe(5);
    expect(lost(1, false, 4)).toBe(1);
  });

  it('lets a divisor below one raise the losses', () => {
    expect(lost(5, false, 0.5)).toBe(10);
  });

  it('loses nobody to no damage', () => {
    expect(lost(0, true, 2, true)).toBe(0);
  });
});
