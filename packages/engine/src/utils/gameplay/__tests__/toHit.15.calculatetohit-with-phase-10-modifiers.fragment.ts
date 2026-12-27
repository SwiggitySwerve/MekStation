import { describe, expect, it } from '@jest/globals';

import {
  RangeBracket,
  calculateToHit,
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

describe('calculateToHit with Phase 10 modifiers', () => {
  // Each attacker fact alone on gunnery 4: the modifier it adds and the total.
  it.each<
    [string, Parameters<typeof createTestAttackerState>[0], string, number]
  >([
    ['pilot wound penalty', { pilotWounds: 2 }, 'Pilot Wounds', 6],
    ['sensor damage penalty', { sensorHits: 1 }, 'Sensor Damage', 6],
    [
      'targeting computer bonus',
      // A targeting computer helps a direct-fire weapon only.
      { targetingComputer: true, weaponType: 'Medium Laser' },
      'Targeting Computer',
      3,
    ],
    ['attacker prone penalty', { prone: true }, 'Attacker Prone', 6],
    ['attacker spotting penalty', { isSpotting: true }, 'Attacker Spotting', 5],
  ])('should apply %s', (_label, facts, name, total) => {
    const attacker = createTestAttackerState({ gunnery: 4, ...facts });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);

    expect(result.finalToHit).toBe(total);
    expect(result.modifiers.some((m) => m.name === name)).toBe(true);
  });

  it('should apply actuator damage penalty', () => {
    const attacker = createTestAttackerState({
      gunnery: 4,
      armDamageByWeapon: {
        'medium-laser': {
          shoulderDestroyed: true,
          upperArmDestroyed: false,
          lowerArmDestroyed: true,
        },
      },
    });
    const target = createTestTargetState();
    const result = calculateToHit({
      attacker,
      target,
      rangeBracket: RangeBracket.Short,
      range: 3,
      weaponId: 'medium-laser',
    });
    // Gunnery 4 + shoulder 4 = 8; the shoulder stands for the whole arm.
    expect(result.finalToHit).toBe(8);
    expect(result.modifiers.some((m) => m.name === 'Actuator Damage')).toBe(
      true,
    );
  });

  it('should apply secondary target penalty (front arc)', () => {
    const attacker = createTestAttackerState({
      gunnery: 4,
      secondaryTarget: { isSecondary: true, inFrontArc: true },
    });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);
    // Gunnery 4 + secondary 1 = 5
    expect(result.finalToHit).toBe(5);
  });

  it('should apply indirect fire penalty (base)', () => {
    const attacker = createTestAttackerState({
      gunnery: 4,
      indirectFire: { isIndirect: true, spotterWalked: false },
    });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);
    // Gunnery 4 + indirect 1 = 5
    expect(result.finalToHit).toBe(5);
  });

  it('should apply called shot penalty', () => {
    const attacker = createTestAttackerState({ gunnery: 4, calledShot: true });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);
    // Gunnery 4 + called 3 = 7
    expect(result.finalToHit).toBe(7);
    expect(result.modifiers.some((m) => m.name === 'Called Shot')).toBe(true);
  });

  it('should combine all new modifiers together', () => {
    const attacker = createTestAttackerState({
      gunnery: 4,
      pilotWounds: 1,
      sensorHits: 1,
      targetingComputer: true,
      // A targeting computer helps a direct-fire weapon only.
      weaponType: 'Medium Laser',
      prone: true,
    });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);
    // Gunnery 4 + wounds 1 + sensor 2 + TC -1 + prone 2 = 8
    expect(result.finalToHit).toBe(8);
  });

  it('should not apply optional modifiers when not set', () => {
    const attacker = createTestAttackerState({ gunnery: 4 });
    const target = createTestTargetState();
    const result = calculateToHit(attacker, target, RangeBracket.Short, 3);
    // Should be same as before: just Gunnery 4
    expect(result.finalToHit).toBe(4);
    expect(result.modifiers.some((m) => m.name === 'Pilot Wounds')).toBe(false);
    expect(result.modifiers.some((m) => m.name === 'Sensor Damage')).toBe(
      false,
    );
    expect(result.modifiers.some((m) => m.name === 'Actuator Damage')).toBe(
      false,
    );
    expect(result.modifiers.some((m) => m.name === 'Targeting Computer')).toBe(
      false,
    );
    expect(result.modifiers.some((m) => m.name === 'Attacker Prone')).toBe(
      false,
    );
    expect(result.modifiers.some((m) => m.name === 'Secondary Target')).toBe(
      false,
    );
    expect(result.modifiers.some((m) => m.name === 'Indirect Fire')).toBe(
      false,
    );
    expect(result.modifiers.some((m) => m.name === 'Called Shot')).toBe(false);
  });
});
