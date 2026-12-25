/** What a wet, broken or level limb changes in a 'Mech's melee (MegaMek 48fcb2f64). */
import type { IComponentDamageState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import type { IPhysicalAttackInput } from '../types';

import { rollChainWhipSnare } from '../chainWhip';
import { calculateKickDamage, calculatePunchDamage } from '../damage';
import { calculatePhysicalDamage } from '../physicalDamage';
import { canPunch } from '../restrictions';
import { calculatePushToHit } from '../toHitBasic';

const WHOLE: IComponentDamageState = {
  engineHits: 0,
  gyroHits: 0,
  sensorHits: 0,
  lifeSupport: 0,
  cockpitHit: false,
  actuators: {},
  weaponsDestroyed: [],
  heatSinksDestroyed: 0,
  jumpJetsDestroyed: 0,
};
const LEFT_SHOULDER_GONE: IComponentDamageState = {
  ...WHOLE,
  actuators: { [ActuatorType.SHOULDER]: true },
  actuatorsByLocation: { left_arm: { [ActuatorType.SHOULDER]: true } },
};

function attack(
  attackType: IPhysicalAttackInput['attackType'],
  extra: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput {
  return {
    attackType,
    attackerTonnage: 65,
    pilotingSkill: 5,
    componentDamage: WHOLE,
    ...extra,
  };
}

describe('damage of a wet limb', () => {
  it.each([
    // 65 t: punch 7, kick 13; halves round up.
    { depth: 0, prone: false, punch: 7, kick: 13 },
    { depth: 1, prone: false, punch: 7, kick: 7 },
    { depth: 1, prone: true, punch: 4, kick: 7 },
    { depth: 2, prone: false, punch: 4, kick: 7 },
  ])('depth $depth, prone $prone', ({ depth, prone, punch, kick }) => {
    const at = {
      attackerWaterDepth: depth,
      attackerProne: prone,
      isUnderwater: true,
    };
    expect(calculatePunchDamage(attack('punch', at))).toBe(punch);
    expect(calculateKickDamage(attack('kick', at))).toBe(kick);
  });

  it("does not read the target's water", () => {
    const at = { attackerWaterDepth: 0, targetWaterDepth: 2 };
    expect(
      calculateKickDamage(attack('kick', { ...at, isUnderwater: true })),
    ).toBe(13);
  });
});

describe('where a kick lands', () => {
  const levels = (attacker: number, base: number, height: number) => ({
    attackerBaseElevation: attacker,
    attackerArmElevation: attacker + 1,
    targetBaseElevation: base,
    targetTopElevation: base + height,
  });
  it.each([
    { what: 'legs on the same level', at: levels(0, 0, 1), table: 'kick' },
    { what: 'arms and head from above', at: levels(1, 0, 1), table: 'punch' },
    { what: 'anywhere on a prone Mech', at: levels(0, 0, 0), table: 'normal' },
  ])('$what', ({ at, table }) => {
    expect(
      calculatePhysicalDamage(attack('kick', { elevationContext: at }))
        .hitTable,
    ).toBe(table);
  });

  it('is known without levels too', () => {
    expect(
      calculatePhysicalDamage(attack('kick', { targetProne: true })).hitTable,
    ).toBe('normal');
    expect(calculatePhysicalDamage(attack('kick')).hitTable).toBe('kick');
  });
});

describe('a destroyed shoulder', () => {
  it('stops only its own arm from punching', () => {
    const with_ = { componentDamage: LEFT_SHOULDER_GONE };
    expect(canPunch(attack('punch', { ...with_, arm: 'left' }))).toMatchObject({
      reasonCode: 'ShoulderDestroyed',
    });
    expect(canPunch(attack('punch', { ...with_, arm: 'right' })).allowed).toBe(
      true,
    );
  });

  it('makes a push two harder for each', () => {
    const base = calculatePushToHit(attack('push')).finalToHit;
    const one = { componentDamage: LEFT_SHOULDER_GONE };
    expect(calculatePushToHit(attack('push', one)).finalToHit).toBe(base + 2);
    const both = {
      componentDamage: {
        ...LEFT_SHOULDER_GONE,
        actuatorsByLocation: {
          left_arm: { [ActuatorType.SHOULDER]: true },
          right_arm: { [ActuatorType.SHOULDER]: true },
        },
      },
    };
    expect(calculatePushToHit(attack('push', both)).finalToHit).toBe(base + 4);
  });
});

it('industrial TSM does not help a chain whip trip', () => {
  const hit = { hit: true, hitLocation: 'left_leg', toHitNumber: 7 } as const;
  const roll = (extra: Partial<IPhysicalAttackInput>) => {
    const dice = [3, 2];
    return rollChainWhipSnare(
      attack('chain-whip', extra),
      hit as never,
      { destroyed: false, destroyedLocations: [] } as never,
      () => dice.shift()!,
    );
  };
  expect(roll({ hasTSM: true, heat: 9 })).toBe(true);
  expect(roll({ hasIndustrialTSM: true })).toBe(false);
});
