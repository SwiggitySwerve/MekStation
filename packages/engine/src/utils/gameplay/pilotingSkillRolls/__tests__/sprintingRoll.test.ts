/** Every piloting roll of a unit that sprinted takes +2 (MegaMek 48fcb2f64 Entity.java:8985). */
import { describe, expect, it } from '@jest/globals';

import { DEFAULT_COMPONENT_DAMAGE } from '@/simulation/runner/SimulationRunnerConstants';

import { createDamagePSR } from '../damageFactories';
import { resolveAllPSRs, resolvePSR } from '../resolution';

const roll = {
  pilotingSkill: 5,
  componentDamage: DEFAULT_COMPONENT_DAMAGE,
  pilotWounds: 0,
  diceRoller: () => 4,
};

describe('a roll made after sprinting', () => {
  it('is 2 harder, alone and among others', () => {
    const psr = createDamagePSR('m1');
    const target = (sprintedThisTurn: boolean) =>
      resolvePSR({ ...roll, psr, sprintedThisTurn }).targetNumber;
    const batch = resolveAllPSRs({
      ...roll,
      pendingPSRs: [psr],
      sprintedThisTurn: true,
    });

    expect(target(true) - target(false)).toBe(2);
    expect(batch.results[0]?.targetNumber).toBe(target(true));
  });
});
