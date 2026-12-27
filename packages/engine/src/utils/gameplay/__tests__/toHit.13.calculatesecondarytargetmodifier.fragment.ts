import { describe, expect, it } from '@jest/globals';

import { CockpitType } from '@/types/construction/CockpitType';

import type { IActuatorDamage, ISecondaryTarget } from './toHit.test-helpers';

import {
  calculateActuatorDamageModifier,
  calculateAttackerProneModifier,
  calculateSecondaryTargetModifier,
  calculateSensorDamageModifier,
  calculateSpottingAttackerModifier,
  calculateTargetingComputerModifier,
} from './toHit.test-helpers';

describe('calculateSecondaryTargetModifier', () => {
  it('should return null when not a secondary target', () => {
    const info: ISecondaryTarget = { isSecondary: false, inFrontArc: true };
    expect(calculateSecondaryTargetModifier(info)).toBeNull();
  });

  it.each([
    ['+1', 'front', true, 1],
    ['+2', 'other', false, 2],
  ])(
    'should return %s for secondary target in %s arc',
    (_penalty, arc, inFrontArc, value) => {
      const info: ISecondaryTarget = { isSecondary: true, inFrontArc };
      expect(calculateSecondaryTargetModifier(info)).toMatchObject({
        value,
        source: 'other',
        description: expect.stringContaining(arc),
      });
    },
  );
});

describe('calculateTargetingComputerModifier', () => {
  it('should return null when no targeting computer', () => {
    expect(calculateTargetingComputerModifier(false)).toBeNull();
  });

  it('should return -1 when targeting computer present', () => {
    expect(calculateTargetingComputerModifier(true)).toMatchObject({
      value: -1,
      source: 'equipment',
    });
  });
});

describe('calculateSensorDamageModifier', () => {
  it.each([
    ["a 'Mech", {}, [0, 2, Infinity]],
    ['an IndustrialMech', { hasIndustrialStructure: true }, [0, Infinity]],
    [
      'a torso-mounted cockpit',
      { cockpitType: CockpitType.TORSO_MOUNTED },
      [0, 2, 4, Infinity],
    ],
    ['a vehicle', { combatStateKind: 'vehicle' }, [0, 1, 2, 3, Infinity]],
  ])('adds what each hit costs %s', (_, unit, byHits) => {
    expect(
      byHits.map(
        (__, sensorHits) =>
          calculateSensorDamageModifier({ ...unit, sensorHits })?.value ?? 0,
      ),
    ).toEqual(byHits);
  });

  it('names the hits', () => {
    expect(calculateSensorDamageModifier({ sensorHits: 1 })).toMatchObject({
      source: 'damage',
      description: '1 sensor hit: +2',
    });
  });
});

describe('calculateActuatorDamageModifier', () => {
  it('should return null when no actuators damaged', () => {
    const damage: IActuatorDamage = {
      shoulderDestroyed: false,
      upperArmDestroyed: false,
      lowerArmDestroyed: false,
    };
    expect(calculateActuatorDamageModifier(damage)).toBeNull();
  });

  // Label, then shoulder, upper arm, lower arm destroyed, then the penalty.
  it.each<[string, boolean, boolean, boolean, number]>([
    ['+1 for upper arm destroyed', false, true, false, 1],
    ['+1 for lower arm destroyed', false, false, true, 1],
    ['+4: the shoulder stands for the whole arm', true, true, true, 4],
  ])(
    'should return %s',
    (
      _label,
      shoulderDestroyed,
      upperArmDestroyed,
      lowerArmDestroyed,
      value,
    ) => {
      const damage: IActuatorDamage = {
        shoulderDestroyed,
        upperArmDestroyed,
        lowerArmDestroyed,
      };
      expect(calculateActuatorDamageModifier(damage)?.value).toBe(value);
    },
  );

  it('should return +4 damage for shoulder destroyed', () => {
    const damage: IActuatorDamage = {
      shoulderDestroyed: true,
      upperArmDestroyed: false,
      lowerArmDestroyed: false,
    };
    expect(calculateActuatorDamageModifier(damage)).toMatchObject({
      value: 4,
      source: 'damage',
    });
  });

  it('should be cumulative and list both parts: upper + lower = +2', () => {
    const damage: IActuatorDamage = {
      shoulderDestroyed: false,
      upperArmDestroyed: true,
      lowerArmDestroyed: true,
    };
    const mod = calculateActuatorDamageModifier(damage);
    expect(mod?.value).toBe(2);
    expect(mod?.description).toContain('lower arm');
    expect(mod?.description).toContain('upper arm');
  });
});

describe('calculateAttackerProneModifier', () => {
  it('should return null when not prone', () => {
    expect(calculateAttackerProneModifier(false)).toBeNull();
  });

  it('should return +2 when attacker is prone', () => {
    expect(calculateAttackerProneModifier(true)).toMatchObject({
      value: 2,
      source: 'other',
    });
  });
});

describe('calculateSpottingAttackerModifier', () => {
  it('should return null when the attacker is not spotting', () => {
    expect(calculateSpottingAttackerModifier(false)).toBeNull();
    expect(calculateSpottingAttackerModifier()).toBeNull();
  });

  it('should apply +1 when the attacker is spotting', () => {
    const modifier = calculateSpottingAttackerModifier(true);
    expect(modifier).toMatchObject({
      name: 'Attacker Spotting',
      value: 1,
      source: 'other',
    });
  });
});
