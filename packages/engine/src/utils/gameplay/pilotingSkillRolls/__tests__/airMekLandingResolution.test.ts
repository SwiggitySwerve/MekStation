import type { IComponentDamageState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { createAirMekLandingPSR } from '../environmentFactories';
import { resolvePSR } from '../resolution';

function damagedLandingState(): IComponentDamageState {
  return {
    engineHits: 0,
    gyroHits: 1,
    sensorHits: 0,
    lifeSupport: 0,
    cockpitHit: false,
    actuators: {
      [ActuatorType.FOOT]: true,
    },
    weaponsDestroyed: [],
    heatSinksDestroyed: 0,
    jumpJetsDestroyed: 0,
  };
}

describe('AirMek landing PSR resolution', () => {
  it('uses the landing-specific modifier instead of generic gyro and actuator modifiers', () => {
    const rolls = [3, 3];
    const result = resolvePSR({
      pilotingSkill: 5,
      psr: createAirMekLandingPSR('lam-1', 1),
      componentDamage: damagedLandingState(),
      pilotWounds: 0,
      diceRoller: () => rolls.shift() ?? 1,
    });

    expect(result.targetNumber).toBe(6);
    expect(result.roll).toBe(6);
    expect(result.passed).toBe(true);
    expect(result.modifiers).toEqual([
      {
        name: 'landing with gyro or leg damage modifier',
        value: 1,
        source: 'airmek_landing',
      },
    ]);
  });
});
