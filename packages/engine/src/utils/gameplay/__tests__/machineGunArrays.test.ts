/**
 * A machine gun array fires its linked guns as one shot (MegaMek 48fcb2f64
 * ComputeToHitIsImpossible.java:1799-1818, MGAWeaponHandler.java:91-151).
 */
import type { IWeapon } from '@/simulation/ai/types';

import { consumeShotAmmo } from '../ammoTracking';
import { getLiveWeaponLegality } from '../attackLegality';
import { clusterRackSize, projectileDamageGroups } from '../clusterWeapons';
import {
  linkMachineGunArrays,
  weaponsWithArrays,
  workingMachineGunArray,
} from '../machineGunArrays';
import { buildWeaponAttacks } from '../weaponAttackBuilder';

function mount(id: string, name: string, location = 'RIGHT_ARM'): IWeapon {
  return {
    id,
    name,
    location,
    damage: 2,
    heat: 0,
    minRange: 0,
    shortRange: 1,
    mediumRange: 2,
    longRange: 3,
    ammoPerTon: 200,
    destroyed: false,
  };
}

const roster = linkMachineGunArrays([
  mount('gun-1', 'Machine Gun'),
  mount('gun-2', 'Machine Gun'),
  mount('gun-3', 'Machine Gun'),
  mount('light', 'Light Machine Gun'),
  mount('far', 'Machine Gun', 'LEFT_ARM'),
  mount('array', 'Machine Gun Array'),
]);
const array = roster[5];

describe('machine gun arrays', () => {
  it('links the guns of its caliber in its own location', () => {
    expect(array).toMatchObject({
      name: 'Machine Gun Array (3)',
      damage: 6,
      linkedGunIds: ['gun-1', 'gun-2', 'gun-3'],
    });
  });

  it('fires the linked guns together and never one by one', () => {
    const fired = buildWeaponAttacks(
      roster.map((weapon) => weapon.id),
      roster,
      'unit',
      undefined,
      { attackerUnit: {} },
    );

    expect(fired.map((attack) => attack.weaponId)).toEqual([
      'light',
      'far',
      'array',
    ]);
    expect(weaponsWithArrays(roster).map((weapon) => weapon.id)).toEqual([
      'light',
      'far',
      'array',
    ]);
  });

  it('rolls its guns on the cluster table and hits one location', () => {
    expect(clusterRackSize(array.id, array.name)).toBe(3);
    expect(
      projectileDamageGroups({
        weaponId: array.id,
        weaponName: array.name,
        perProjectile: 2,
        landedDamage: 4,
        optionalRules: undefined,
      }),
    ).toEqual([4]);
  });

  it('loses a destroyed gun', () => {
    const unit = { destroyedEquipment: ['gun-2'] };

    expect(workingMachineGunArray(array, roster, unit)).toMatchObject({
      name: 'Machine Gun Array (2)',
      damage: 4,
    });
  });

  it('frees its guns when the array itself is destroyed', () => {
    const unit = { destroyedEquipment: ['array'] };

    expect(getLiveWeaponLegality(roster[0], unit, { roster })).toEqual({
      legal: true,
    });
  });

  it('spends one round for each gun, across bins', () => {
    const bin = (binId: string, remainingRounds: number) => ({
      binId,
      weaponType: 'Machine Gun',
      location: 'left_torso',
      remainingRounds,
      maxRounds: 200,
      isExplosive: true,
    });

    expect(
      consumeShotAmmo(
        { a: bin('a', 2), b: bin('b', 200) },
        'unit',
        array.name,
        3,
      ).map(({ event }) => [event.binId, event.roundsConsumed]),
    ).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });
});
